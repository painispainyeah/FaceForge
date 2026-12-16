import './style.css';
import { FaceForge } from './faceforge.js';

const $ = (id) => document.getElementById(id);
const forge = new FaceForge($('viewport'));
let selectedFile = null;
let reconstructionLoaded = false;

function setStatus(message, state = '') {
  $('modelStatus').textContent = message;
  $('modelStatus').dataset.state = state;
}

function setBusy(busy) {
  $('reconstructButton').disabled = busy || !selectedFile;
  $('reconstructButton').textContent = busy ? 'Reconstructing…' : 'Reconstruct 3D face';
}

async function checkBackend() {
  try {
    const response = await fetch('/api/status');
    if (!response.ok) throw new Error('Backend is not responding');
    const status = await response.json();
    $('backendStatus').textContent = status.ready ? (status.engine_loaded ? 'MODEL LOADED' : 'READY') : 'NOT CONFIGURED';
    $('backendStatus').className = status.ready ? 'good' : 'bad';
    $('gpuStatus').textContent = status.cuda_available ? status.cuda_device : 'CPU mode';
    $('setupNotice').textContent = status.ready
      ? 'DECA and FLAME assets found. The neural model loads once and stays in local memory for subsequent portraits.'
      : status.message || 'Install DECA and its model files. See README.';
  } catch {
    $('backendStatus').textContent = 'OFFLINE';
    $('backendStatus').className = 'bad';
    $('gpuStatus').textContent = 'Unknown';
    $('setupNotice').textContent = 'Start the FaceForge Python backend. See README for the one-time setup and launch commands.';
  }
}

function acceptFile(file) {
  if (!file) return;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    $('sourceStatus').textContent = 'Use a JPG, PNG or WEBP image.';
    return;
  }
  if (file.size > 12 * 1024 * 1024) {
    $('sourceStatus').textContent = 'Image is too large. Maximum size is 12 MB.';
    return;
  }
  selectedFile = file;
  const preview = $('portraitPreview');
  const previous = preview.dataset.objectUrl;
  if (previous) URL.revokeObjectURL(previous);
  const objectUrl = URL.createObjectURL(file);
  preview.src = objectUrl;
  preview.dataset.objectUrl = objectUrl;
  preview.hidden = false;
  $('uploadTitle').textContent = file.name;
  $('uploadHint').textContent = 'Portrait selected · click to replace';
  $('sourceStatus').textContent = (file.size / 1024 / 1024).toFixed(2) + ' MB · ready for reconstruction';
  $('reconstructButton').disabled = false;
  setStatus('IMAGE READY');
}

$('portraitInput').addEventListener('change', event => acceptFile(event.target.files?.[0]));

const dropZone = $('dropZone');
dropZone.addEventListener('dragover', event => {
  event.preventDefault();
  dropZone.classList.add('dragging');
});
dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragging'));
dropZone.addEventListener('drop', event => {
  event.preventDefault();
  dropZone.classList.remove('dragging');
  acceptFile(event.dataTransfer.files?.[0]);
});

$('reconstructButton').addEventListener('click', async () => {
  if (!selectedFile) return;
  setBusy(true);
  $('sourceStatus').textContent = 'Sending portrait to the local reconstruction service…';
  setStatus('RUNNING DECA', 'busy');
  try {
    const form = new FormData();
    form.append('image', selectedFile, selectedFile.name);
    const response = await fetch('/api/reconstruct', { method: 'POST', body: form });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.detail || 'Reconstruction failed.');

    $('sourceStatus').textContent = 'Loading dense reconstructed facial surface…';
    const meshStats = await forge.loadReconstruction({
      detailUrl: payload.files.detail_obj,
      meshUrl: payload.files.mesh_obj,
      materialUrl: payload.files.material
    });
    reconstructionLoaded = true;
    $('exportButton').disabled = false;
    $('emptyState')?.remove();
    const device = payload.metadata?.device || payload.device || 'local';
    $('sourceStatus').textContent =
      meshStats.vertices.toLocaleString() + ' detail vertices · ' +
      meshStats.triangles.toLocaleString() + ' triangles · ' + device;
    $('backendStatus').textContent = 'MODEL LOADED';
    $('backendStatus').className = 'good';
    setStatus('RECONSTRUCTION COMPLETE', 'success');
  } catch (error) {
    console.error(error);
    $('sourceStatus').textContent = error.message || 'Reconstruction failed.';
    setStatus('RECONSTRUCTION FAILED', 'error');
  } finally {
    setBusy(false);
    checkBackend();
  }
});

$('exportButton').addEventListener('click', async () => {
  if (!reconstructionLoaded) return;
  $('exportButton').disabled = true;
  setStatus('EXPORTING GLB', 'busy');
  try {
    await forge.exportGLB();
    setStatus('GLB EXPORTED', 'success');
  } catch (error) {
    console.error(error);
    setStatus('EXPORT FAILED', 'error');
  } finally {
    $('exportButton').disabled = false;
  }
});

$('resetButton').addEventListener('click', () => forge.resetView());
window.addEventListener('beforeunload', () => {
  const url = $('portraitPreview').dataset.objectUrl;
  if (url) URL.revokeObjectURL(url);
  forge.dispose();
});

checkBackend();
