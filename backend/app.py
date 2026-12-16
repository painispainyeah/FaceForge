from __future__ import annotations

import os
import re
import subprocess
import sys
import uuid
from pathlib import Path
from typing import Any

import torch
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.staticfiles import StaticFiles
from PIL import Image, UnidentifiedImageError

ROOT = Path(__file__).resolve().parents[1]
DECA_ROOT = Path(os.environ.get("FACEFORGE_DECA_ROOT", ROOT / "vendor" / "DECA")).resolve()
OUTPUT_ROOT = Path(os.environ.get("FACEFORGE_OUTPUT_DIR", ROOT / "backend" / "outputs")).resolve()
MAX_UPLOAD_BYTES = 12 * 1024 * 1024
ALLOWED_FORMATS = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp"}

app = FastAPI(title="FaceForge Local Reconstruction API", version="0.2.0")
OUTPUT_ROOT.mkdir(parents=True, exist_ok=True)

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
        return False, "CUDA unavailable"
    except Exception as exc:
        return False, f"PyTorch error: {exc}"


def missing_assets() -> list[str]:
    missing = [label for label, path in REQUIRED_ASSETS.items() if not path.is_file()]
    if not (DECA_ROOT / "demos" / "demo_reconstruct.py").is_file():
        missing.append("DECA source checkout")
    return missing


@app.get("/api/status")
def status() -> dict[str, Any]:
    missing = missing_assets()
    cuda_available, cuda_device = cuda_info()
    return {
        "ready": not missing,
        "deca_root": str(DECA_ROOT),
        "missing": missing,
        "cuda_available": cuda_available,
        "cuda_device": cuda_device,
        "message": (
            "DECA and FLAME assets are ready."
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

    if missing_assets():
        raise HTTPException(
            status_code=503,
            detail="The DECA engine is not installed or its FLAME model files are missing. Follow the setup instructions in README.md.",
        )

    raw = image.file.read(MAX_UPLOAD_BYTES + 1)
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Image exceeds the 12 MB upload limit.")

    try:
        from io import BytesIO
        with Image.open(BytesIO(raw)) as opened:
            image_format = opened.format
            width, height = opened.size
            if image_format not in ALLOWED_FORMATS:
                raise HTTPException(status_code=415, detail="Unsupported image format.")
            if width < 128 or height < 128:
                raise HTTPException(status_code=400, detail="Portrait must be at least 128 × 128 pixels.")
            if width > 8000 or height > 8000:
                raise HTTPException(status_code=400, detail="Image dimensions are too large.")
            opened.verify()
    except UnidentifiedImageError as exc:
        raise HTTPException(status_code=400, detail="The uploaded file is not a valid image.") from exc

    job_id = uuid.uuid4().hex
    job_root = OUTPUT_ROOT / job_id
    input_dir = job_root / "input"
    result_dir = job_root / "result"
    input_dir.mkdir(parents=True, exist_ok=True)
    result_dir.mkdir(parents=True, exist_ok=True)

    safe_stem = re.sub(r"[^a-zA-Z0-9_-]+", "_", Path(image.filename).stem).strip("_")[:48] or "portrait"
    input_path = input_dir / f"{safe_stem}{ALLOWED_FORMATS[image_format]}"
    input_path.write_bytes(raw)

    cuda_available, _ = cuda_info()
    device = "cuda" if cuda_available else "cpu"
    command = [
        sys.executable,
        str(DECA_ROOT / "demos" / "demo_reconstruct.py"),
        "--inputpath", str(input_path),
        "--savefolder", str(result_dir),
        "--device", device,
        "--iscrop", "True",
        "--detector", "fan",
        "--rasterizer_type", "standard",
        "--render_orig", "False",
        "--useTex", "False",
        "--saveObj", "True",
        "--saveVis", "True",
        "--saveImages", "True",
    ]

    try:
        completed = subprocess.run(
            command,
            cwd=str(DECA_ROOT),
            capture_output=True,
            text=True,
            timeout=300,
            check=False,
            env={**os.environ, "PYTHONUNBUFFERED": "1"},
        )
    except subprocess.TimeoutExpired as exc:
        raise HTTPException(status_code=504, detail="DECA reconstruction timed out after five minutes.") from exc
    except OSError as exc:
        raise HTTPException(status_code=500, detail=f"Could not start DECA: {exc}") from exc

    if completed.returncode != 0:
        details = (completed.stderr or completed.stdout or "No diagnostic output.")[-5000:]
        raise HTTPException(
            status_code=500,
            detail="DECA failed. Check the Python environment and model assets.\n" + details,
        )

    model_dir = result_dir / input_path.stem
    coarse_obj = model_dir / f"{input_path.stem}.obj"
    detail_obj = model_dir / f"{input_path.stem}_detail.obj"
    material_file = model_dir / f"{input_path.stem}.mtl"
    texture_file = model_dir / f"{input_path.stem}.png"

    if not coarse_obj.is_file() or not detail_obj.is_file():
        raise HTTPException(
            status_code=500,
            detail="DECA finished but did not produce the expected OBJ files. Check its console output.",
        )

    def asset_url(path: Path) -> str:
        return f"/outputs/{job_id}/result/{path.parent.name}/{path.name}"

    return {
        "job_id": job_id,
        "device": device,
        "files": {
            "detail_obj": asset_url(detail_obj),
            "mesh_obj": asset_url(coarse_obj),
            "material": asset_url(material_file) if material_file.is_file() else None,
            "texture": asset_url(texture_file) if texture_file.is_file() else None,
        },
        "log": (completed.stdout or "")[-2000:],
    }


app.mount("/outputs", StaticFiles(directory=str(OUTPUT_ROOT)), name="outputs")
