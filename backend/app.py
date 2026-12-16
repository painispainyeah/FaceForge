from __future__ import annotations

import json
import os
import re
import uuid
from io import BytesIO
from pathlib import Path
from typing import Any

import torch
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.staticfiles import StaticFiles
from PIL import Image, ImageOps, UnidentifiedImageError

from backend.deca_engine import DecaEngine

ROOT = Path(__file__).resolve().parents[1]
DECA_ROOT = Path(os.environ.get("FACEFORGE_DECA_ROOT", ROOT / "vendor" / "DECA")).resolve()
OUTPUT_ROOT = Path(os.environ.get("FACEFORGE_OUTPUT_DIR", ROOT / "backend" / "outputs")).resolve()
MAX_UPLOAD_BYTES = 12 * 1024 * 1024
ALLOWED_FORMATS = {"JPEG", "PNG", "WEBP"}

app = FastAPI(title="FaceForge Local Reconstruction API", version="0.3.0")
OUTPUT_ROOT.mkdir(parents=True, exist_ok=True)
_engine: DecaEngine | None = None

REQUIRED_ASSETS = {
    "DECA checkpoint": DECA_ROOT / "data" / "deca_model.tar",
    "FLAME 2020 model": DECA_ROOT / "data" / "generic_model.pkl",
    "FLAME topology": DECA_ROOT / "data" / "head_template.obj",
    "FLAME landmark embedding": DECA_ROOT / "data" / "landmark_embedding.npy",
    "DECA detail template": DECA_ROOT / "data" / "texture_data_256.npy",
    "DECA displacement": DECA_ROOT / "data" / "fixed_displacement_256.npy",
    "UV face mask": DECA_ROOT / "data" / "uv_face_mask.png",
    "UV eye mask": DECA_ROOT / "data" / "uv_face_eye_mask.png",
    "Mean texture": DECA_ROOT / "data" / "mean_texture.jpg",
}


def cuda_info() -> tuple[bool, str]:
    try:
        available = torch.cuda.is_available()
        if available:
            return True, torch.cuda.get_device_name(0)
        return False, "CPU mode"
    except Exception as exc:
        return False, f"PyTorch error: {exc}"


def missing_assets() -> list[str]:
    missing = [label for label, path in REQUIRED_ASSETS.items() if not path.is_file()]
    if not (DECA_ROOT / "demos" / "demo_reconstruct.py").is_file():
        missing.append("DECA source checkout")
    return missing


def get_engine() -> DecaEngine:
    global _engine
    if _engine is None:
        _engine = DecaEngine(DECA_ROOT)
    return _engine


@app.get("/api/status")
def status() -> dict[str, Any]:
    missing = missing_assets()
    cuda_available, cuda_device = cuda_info()
    return {
        "ready": not missing,
        "engine_loaded": _engine is not None and _engine._model is not None,
        "deca_root": str(DECA_ROOT),
        "missing": missing,
        "cuda_available": cuda_available,
        "cuda_device": cuda_device,
        "message": (
            "DECA and FLAME assets are ready. The model loads on the first reconstruction."
            if not missing
            else "Missing reconstruction assets: " + ", ".join(missing)
        ),
    }


@app.post("/api/reconstruct")
def reconstruct(image: UploadFile = File(...)) -> dict[str, Any]:
    if not image.filename:
        raise HTTPException(status_code=400, detail="Choose an image first.")

    suffix = Path(image.filename).suffix.lower()
    if suffix not in {".jpg", ".jpeg", ".png", ".webp"}:
        raise HTTPException(status_code=415, detail="Use a JPG, PNG or WEBP portrait.")

    missing = missing_assets()
    if missing:
        raise HTTPException(
            status_code=503,
            detail="The DECA engine is not installed or its FLAME model files are missing: "
            + ", ".join(missing)
            + ". Follow README.md.",
        )

    raw = image.file.read(MAX_UPLOAD_BYTES + 1)
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Image exceeds the 12 MB upload limit.")

    try:
        with Image.open(BytesIO(raw)) as opened:
            if opened.format not in ALLOWED_FORMATS:
                raise HTTPException(status_code=415, detail="Unsupported image format.")
            portrait = ImageOps.exif_transpose(opened).convert("RGB")
            width, height = portrait.size
            if width < 128 or height < 128:
                raise HTTPException(status_code=400, detail="Portrait must be at least 128 × 128 pixels.")
            if width > 8000 or height > 8000:
                raise HTTPException(status_code=400, detail="Image dimensions are too large.")
    except UnidentifiedImageError as exc:
        raise HTTPException(status_code=400, detail="The uploaded file is not a valid image.") from exc
    except Image.DecompressionBombError as exc:
        raise HTTPException(status_code=400, detail="Image dimensions are unsafe.") from exc

    job_id = uuid.uuid4().hex
    job_root = OUTPUT_ROOT / job_id
    input_dir = job_root / "input"
    result_dir = job_root / "result"
    input_dir.mkdir(parents=True, exist_ok=True)
    result_dir.mkdir(parents=True, exist_ok=True)

    safe_stem = re.sub(r"[^a-zA-Z0-9_-]+", "_", Path(image.filename).stem).strip("_")[:48] or "portrait"
    input_path = input_dir / f"{safe_stem}.jpg"
    portrait.save(input_path, format="JPEG", quality=96, optimize=True)

    try:
        result = get_engine().reconstruct(input_path, result_dir / safe_stem)
    except Exception as exc:
        # Keep the full traceback in the local backend console, but return a
        # useful bounded message to the browser.
        import traceback
        traceback.print_exc()
        raise HTTPException(
            status_code=500,
            detail=f"DECA reconstruction failed: {type(exc).__name__}: {exc}",
        ) from exc

    def asset_url(path: Path) -> str | None:
        if not path.is_file():
            return None
        relative = path.relative_to(OUTPUT_ROOT).as_posix()
        return f"/outputs/{relative}"

    metadata = result["metadata"]
    return {
        "job_id": job_id,
        "device": metadata["device"],
        "metadata": metadata,
        "files": {
            "detail_obj": asset_url(result["detail_obj"]),
            "mesh_obj": asset_url(result["coarse_obj"]),
            "material": asset_url(result["material"]),
            "texture": asset_url(result["texture"]),
            "coefficients": asset_url(result["coefficients"]),
        },
    }


app.mount("/outputs", StaticFiles(directory=str(OUTPUT_ROOT)), name="outputs")
