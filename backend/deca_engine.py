from __future__ import annotations

import json
import sys
import threading
from pathlib import Path
from typing import Any

import numpy as np
import torch


class DecaEngine:
    """Keep one DECA model resident in memory for repeated local reconstructions."""

    def __init__(self, deca_root: Path) -> None:
        self.deca_root = deca_root.resolve()
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        self._model: Any = None
        self._dataset_module: Any = None
        self._lock = threading.Lock()

    def _load(self) -> None:
        if self._model is not None:
            return

        if not (self.deca_root / "demos" / "demo_reconstruct.py").is_file():
            raise RuntimeError(f"DECA source was not found at {self.deca_root}")

        # Older DECA/Chumpy releases still reference aliases removed by newer NumPy.
        for alias, value in {
            "bool": bool,
            "int": int,
            "float": float,
            "complex": complex,
            "object": object,
            "str": str,
        }.items():
            if alias not in np.__dict__:
                setattr(np, alias, value)

        root_string = str(self.deca_root)
        if root_string not in sys.path:
            sys.path.insert(0, root_string)

        from decalib.deca import DECA
        from decalib.datasets import datasets
        from decalib.utils.config import get_cfg_defaults

        config = get_cfg_defaults()
        config.deca_dir = root_string
        config.pretrained_modelpath = str(self.deca_root / "data" / "deca_model.tar")
        config.rasterizer_type = "standard"
        # Use the image-derived UV texture. This avoids requiring the optional
        # FLAME albedo/BFM texture package while preserving the portrait texture.
        config.model.use_tex = False
        config.model.extract_tex = True

        # The released checkpoint may contain CUDA-tagged tensors. Explicit
        # map_location also lets the backend fall back to CPU on machines
        # without a CUDA-capable device.
        original_torch_load = torch.load

        def load_checkpoint(*args: Any, **kwargs: Any) -> Any:
            kwargs.setdefault("map_location", self.device)
            return original_torch_load(*args, **kwargs)

        torch.load = load_checkpoint
        try:
            self._model = DECA(config=config, device=self.device)
        finally:
            torch.load = original_torch_load

        self._model.eval()
        self._dataset_module = datasets

    def reconstruct(self, image_path: Path, output_dir: Path) -> dict[str, Any]:
        with self._lock:
            self._load()
            assert self._model is not None
            assert self._dataset_module is not None

            test_data = self._dataset_module.TestData(
                str(image_path),
                iscrop=True,
                face_detector="fan",
            )
            if len(test_data) != 1:
                raise RuntimeError("DECA did not produce exactly one portrait sample.")

            sample = test_data[0]
            image_tensor = sample["image"].to(self.device).unsqueeze(0)

            with torch.inference_mode():
                codedict = self._model.encode(image_tensor)
                opdict, visdict = self._model.decode(codedict)

            output_dir.mkdir(parents=True, exist_ok=True)
            stem = image_path.stem
            coarse_obj = output_dir / f"{stem}.obj"
            detail_obj = output_dir / f"{stem}_detail.obj"

            # DECA writes a textured coarse FLAME mesh plus a dense,
            # displacement-refined facial surface with per-vertex color.
            self._model.save_obj(str(coarse_obj), opdict)

            if not coarse_obj.is_file() or not detail_obj.is_file():
                raise RuntimeError("DECA completed but did not write both expected OBJ meshes.")

            coefficients = {}
            for key in ("shape", "exp", "pose", "cam", "light"):
                value = codedict.get(key)
                if value is not None:
                    coefficients[key] = value.detach().float().cpu().numpy()

            coefficient_path = output_dir / "coefficients.npz"
            np.savez_compressed(coefficient_path, **coefficients)

            metadata = {
                "engine": "DECA",
                "model": "FLAME",
                "device": self.device,
                "vertices": int(opdict["verts"].shape[1]),
                "detail_vertices": self._count_obj_vertices(detail_obj),
                "identity_dimensions": int(codedict["shape"].shape[-1]),
                "expression_dimensions": int(codedict["exp"].shape[-1]),
                "pose_dimensions": int(codedict["pose"].shape[-1]),
                "coefficients": coefficient_path.name,
            }
            (output_dir / "metadata.json").write_text(
                json.dumps(metadata, indent=2),
                encoding="utf-8",
            )

            return {
                "coarse_obj": coarse_obj,
                "detail_obj": detail_obj,
                "material": output_dir / f"{stem}.mtl",
                "texture": output_dir / f"{stem}.png",
                "coefficients": coefficient_path,
                "metadata": metadata,
            }

    @staticmethod
    def _count_obj_vertices(path: Path) -> int:
        count = 0
        with path.open("r", encoding="utf-8", errors="ignore") as stream:
            for line in stream:
                if line.startswith("v "):
                    count += 1
        return count
