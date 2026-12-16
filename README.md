# FaceForge

FaceForge is a local-first single-image 3D face reconstruction workspace. The browser is the editor and viewer; actual reconstruction runs on the local Python backend using **DECA + FLAME**.

A portrait is passed through DECA's pretrained neural encoder and FLAME decoder. FaceForge retains the predicted identity shape, expression, pose and lighting coefficients, and loads DECA's dense displacement-refined facial surface into the Three.js viewport. This is neural 3D reconstruction, not the old slider-driven procedural head.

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

\`\`\`powershell
Set-ExecutionPolicy -Scope Process Bypass
.\scripts\setup-deca.ps1
\`\`\`

The script creates a Python virtual environment, clones the DECA source into \`vendor/DECA\`, installs the backend and DECA dependencies, and downloads the DECA checkpoint.

**You must obtain FLAME yourself.** Register at https://flame.is.tue.mpg.de/, accept the FLAME license, download the FLAME 2020 model, and copy \`generic_model.pkl\` into:

\`\`\`
vendor/DECA/data/generic_model.pkl
\`\`\`

The DECA checkout includes the small topology, mask and detail-template assets. The backend checks that these files and the pretrained checkpoint and FLAME model are present.

## Start FaceForge

Open two PowerShell terminals in the repository root.

Terminal 1, local reconstruction API:

\`\`\`powershell
.\.venv-deca\Scripts\Activate.ps1
python -m uvicorn backend.app:app --host 127.0.0.1 --port 8000
\`\`\`

Terminal 2, web app:

\`\`\`powershell
npm install
npm run dev
\`\`\`

Open the Vite URL, normally http://127.0.0.1:5173. The Vite development server proxies API and mesh requests to the local backend. Portraits stay on your computer.

## Reconstruct

1. Select one clear, front-facing portrait.
2. Click **Reconstruct 3D face**.
3. DECA detects/crops the face and predicts the FLAME identity, expression and pose parameters.
4. DECA's detail decoder predicts a UV displacement map. The backend converts that into a dense facial surface and extracts a UV texture from the portrait.
5. FaceForge loads the dense mesh into the viewport.
6. Export the result as GLB.

The model is loaded once and kept in memory by the backend, so later reconstructions do not need to reload the neural network. The first reconstruction can take longer while PyTorch initializes and the face detector obtains its weights.

## Output

Each reconstruction is saved under \`backend/outputs/<job-id>/result/<portrait-name>/\`:

- \`*_detail.obj\` - dense displacement-refined facial surface with per-vertex color; this is what the viewport displays.
- \`*.obj\`, \`*.mtl\`, \`*.png\` - coarse FLAME mesh and extracted UV texture.
- \`coefficients.npz\` - predicted identity shape, expression, pose, camera and lighting coefficients.
- \`metadata.json\` - model and mesh statistics.

The browser can export the loaded detailed mesh as GLB.

## Limitations

A single photograph cannot reveal hidden geometry such as the back of the skull, ears, hair or neck. DECA reconstructs a fitted facial surface; it is not a complete full-head scan. Single-view texture is incomplete on unseen regions. Use a neutral, well-lit, front-facing image for best results.

DECA's model is not a general-purpose commercial license. The code and checkpoint are for non-commercial scientific research, and FLAME has separate terms.

## API

- \`GET /api/status\` - checks DECA, FLAME and CUDA readiness.
- \`POST /api/reconstruct\` - accepts one image and returns reconstructed mesh asset URLs.
- \`/outputs/<job>/<file>\` - serves generated local mesh assets.

## Project structure

- \`src/\` - Three.js viewport and browser UI
- \`backend/app.py\` - local reconstruction API
- \`backend/deca_engine.py\` - persistent DECA model and FLAME inference
- \`scripts/setup-deca.ps1\` - Windows environment setup
- \`vendor/DECA/\` - upstream DECA checkout (ignored by Git)
- \`backend/outputs/\` - generated reconstructions (ignored by Git)
