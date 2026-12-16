$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

Write-Host ""
Write-Host "FaceForge / DECA setup" -ForegroundColor Cyan
Write-Host "DECA is licensed for non-commercial scientific research. FLAME has a separate license."
$Accept = Read-Host "Have you read and accepted the DECA non-commercial research license? Type YES to continue"
if ($Accept -cne "YES") {
    throw "Setup cancelled. Review the DECA license before downloading its model."
}

if (-not (Get-Command py -ErrorAction SilentlyContinue)) {
    throw "Python Launcher (py) was not found. Install Python 3.10 and enable the Python Launcher."
}
if (-not (Get-Command git -ErrorAction SilentlyContinue)) {
    throw "Git was not found. Install Git for Windows first."
}

$Python = Join-Path $Root ".venv-deca\Scripts\python.exe"
if (-not (Test-Path $Python)) {
    py -3.10 -m venv (Join-Path $Root ".venv-deca")
}
if (-not (Test-Path $Python)) {
    throw "Could not create the Python 3.10 environment. Confirm that Python 3.10 is installed (py -0p)."
}

$DecaRoot = Join-Path $Root "vendor\DECA"
if (-not (Test-Path (Join-Path $DecaRoot "demos\demo_reconstruct.py"))) {
    New-Item -ItemType Directory -Force -Path (Join-Path $Root "vendor") | Out-Null
    git clone --depth 1 https://github.com/YadiraF/DECA.git $DecaRoot
}

& $Python -m pip install --upgrade pip setuptools wheel
if ($LASTEXITCODE -ne 0) { throw "Could not update pip." }

Write-Host "Installing PyTorch CUDA 11.6 wheels for the DECA environment..." -ForegroundColor Cyan
& $Python -m pip install torch==1.12.1+cu116 torchvision==0.13.1+cu116 --extra-index-url https://download.pytorch.org/whl/cu116
if ($LASTEXITCODE -ne 0) { throw "PyTorch installation failed. See https://pytorch.org/get-started/previous-versions/ for compatible wheels." }

& $Python -m pip install numpy==1.23.5 scipy==1.10.1 scikit-image==0.21.0 opencv-python==4.8.1.78 face-alignment==1.4.1 yacs==0.1.8 kornia==0.4.0 ninja fvcore chumpy==0.70 PyYAML==6.0.2 fastapi==0.115.12 "uvicorn[standard]==0.34.0" python-multipart==0.0.20 pillow==11.1.0
if ($LASTEXITCODE -ne 0) { throw "DECA / backend dependency installation failed." }

$DataDir = Join-Path $DecaRoot "data"
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null
$Checkpoint = Join-Path $DataDir "deca_model.tar"
if (-not (Test-Path $Checkpoint)) {
    Write-Host "Downloading DECA pretrained checkpoint (about 414 MB)..." -ForegroundColor Cyan
    Invoke-WebRequest -Uri "https://drive.usercontent.google.com/download?id=1rp8kdyLPvErw2dTmqtjISRVvQLj6Yzje&export=download" -OutFile $Checkpoint
}
if ((Get-Item $Checkpoint).Length -lt 100MB) {
    throw "The DECA checkpoint download looks incomplete. Delete vendor\DECA\data\deca_model.tar and run setup again."
}

Write-Host ""
Write-Host "DECA code, checkpoint and Python environment are ready." -ForegroundColor Green
Write-Host "ONE MANUAL STEP REMAINS: download FLAME 2020 from https://flame.is.tue.mpg.de/ after accepting its license."
Write-Host "Copy generic_model.pkl to: $DataDir\generic_model.pkl"
Write-Host "Then start the backend with:"
Write-Host "  .\.venv-deca\Scripts\Activate.ps1"
Write-Host "  python -m uvicorn backend.app:app --host 127.0.0.1 --port 8000"
