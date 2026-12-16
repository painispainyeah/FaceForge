# FaceForge

FaceForge is a local-first single-image 3D face reconstruction workspace. The browser is the editor and viewer; actual reconstruction runs on the local Python backend using **DECA + FLAME**.

This replaces the original procedural placeholder. A portrait is passed to DECA, which predicts FLAME identity shape, expression, pose and person-specific facial detail. The resulting mesh and image-derived texture are loaded into the Three.js viewport and can be exported as GLB.

## Important model licensing

DECA's code and pretrained model are released for **non-commercial scientific research purposes**. FLAME is separately licensed and requires registration and acceptance of its terms. Review both licenses before use. This repository does not redistribute DECA weights or the FLAME model.

- DECA: https://github.com/YadiraF/DECA
- DECA project and license: https://deca.is.tue.mpg.de/
- FLAME registration and model download: https://flame.is.tue.mpg.de/

## Requirements

- Windows 10/11
- Node.js 20+
- Python 3.10
- NVIDIA GPU recommended (the setup script installs PyTorch CUDA 11.6 for the DECA environment)
- The DECA pretrained checkpoint and licensed FLAME model files

## One-time setup (PowerShell)

Run from the FaceForge repository root:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\scripts\setup-deca.ps1
```

The script creates a Python virtual environment, clones the DECA source into `vendor/DECA`, installs the backend and DECA dependencies, and downloads the DECA checkpoint.

**You must obtain FLAME yourself.** Register at https://flame.is.tue.mpg.de/, accept the FLAME license, download the FLAME 2020 model, and copy `generic_model.pkl` into:

```
vendor/DECA/data/generic_model.pkl
```

The DECA repository supplies its other small topology, mask and detail-template assets. The setup script checks for the large checkpoint; the backend health endpoint checks the FLAME model too.

## Start FaceForge

Open two PowerShell terminals in the repository root.

Terminal 1, local reconstruction API:

```powershell
.\.venv-deca\Scripts\Activate.ps1
python -m uvicorn backend.app:app --host 127.0.0.1 --port 8000
```

Terminal 2, web app:

```powershell
npm install
npm run dev
```

Open the Vite URL, normally http://127.0.0.1:5173. The Vite development server proxies API and mesh requests to the local backend. Images are not uploaded to a remote service.

## Reconstruct

1. Select one clear, front-facing portrait.
2. Click **Reconstruct 3D face**.
3. DECA detects/crops the face and predicts the FLAME mesh and facial detail.
4. FaceForge loads the detailed mesh into the viewport.
5. Export the result as GLB.

The first reconstruction can take longer while PyTorch initializes and face detector assets are downloaded.

## Output and limitations

- The detailed DECA mesh is exported from the reconstruction result as an OBJ with per-vertex color.
- The coarse FLAME mesh, MTL and image-derived UV texture are also retained in the local output folder.
- GLB export packages the loaded mesh and its materials.
- A single photo cannot reveal hidden geometry such as the back of the skull, ears, hair or neck. DECA reconstructs a fitted facial surface; it is not a complete full-head scan.
- Single-view texture is incomplete on unseen regions. Use a neutral, well-lit, front-facing image for best results.

## API

- `GET /api/status` - checks DECA, FLAME and CUDA readiness.
- `POST /api/reconstruct` - accepts one image and returns reconstructed mesh asset URLs.
- `/outputs/<job>/<file>` - serves generated local mesh assets.

## Project structure

- `src/` - Three.js viewport and browser UI
- `backend/app.py` - local reconstruction API and DECA runner
- `scripts/setup-deca.ps1` - Windows environment setup
- `vendor/DECA/` - upstream DECA checkout (ignored by Git)
- `backend/outputs/` - generated reconstructions (ignored by Git)
