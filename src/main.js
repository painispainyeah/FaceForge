import './style.css';
import { FaceLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { FaceForge } from './faceforge.js';

const $ = (id) => document.getElementById(id);
const controlIds = ['headWidth', 'jawWidth', 'faceLength', 'noseSize', 'skinColor', 'hairColor', 'hairLength', 'hairDensity'];
const forge = new FaceForge($('viewport'));
let faceLandmarker = null;
let portraitImage = null;
let currentParams = Object.fromEntries(controlIds.map(id => [id, $(id).value]));

function readParams() {
  const params = {};
  for (const id of controlIds) {
    const input = $(id);
    params[id] = input.type === 'range' ? Number(input.value) : input.value;
    const output = $(id + 'Value');
    if (output) output.value = Number(input.value).toFixed(2);
  }
  currentParams = params;
  return params;
}

function updateModel() {
  forge.update(readParams());
  $('modelStatus').textContent = 'UPDATED';
}

for (const id of controlIds) {
  $(id).addEventListener('input', updateModel);
}

$('generateButton').addEventListener('click', () => {
  forge.update(readParams());
  $('modelStatus').textContent = 'GENERATED';
});

$('exportButton').addEventListener('click', async () => {
  $('modelStatus').textContent = 'EXPORTING…';
  try {
    await forge.exportGLB();
    $('modelStatus').textContent = 'GLB EXPORTED';
  } catch (error) {
    console.error(error);
    $('modelStatus').textContent = 'EXPORT FAILED';
  }
});

$('portraitInput').addEventListener('change', (event) => {
  const file = event.target.files?.[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    $('sourceStatus').textContent = 'Please choose an image file.';
    return;
  }
  const url = URL.createObjectURL(file);
  const image = new Image();
  image.onload = () => {
    if (portraitImage) URL.revokeObjectURL(portraitImage.src);
    portraitImage = image;
    $('sourceStatus').textContent = file.name + ' · ' + image.naturalWidth + '×' + image.naturalHeight;
    $('analyzeButton').disabled = false;
    URL.revokeObjectURL(url);
  };
  image.onerror = () => {
    URL.revokeObjectURL(url);
    $('sourceStatus').textContent = 'Could not load this image.';
  };
  image.src = url;
});

async function getLandmarker() {
  if (faceLandmarker) return faceLandmarker;
  $('modelStatus').textContent = 'LOADING FACE MODEL…';
  const vision = await FilesetResolver.forVisionTasks('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/wasm');
  const modelAssetPath = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
  try {
    faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath, delegate: 'GPU' },
      runningMode: 'IMAGE',
      numFaces: 1,
      outputFaceBlendshapes: true
    });
  } catch (gpuError) {
    console.warn('GPU face landmark initialization failed; falling back to CPU.', gpuError);
    faceLandmarker = await FaceLandmarker.createFromOptions(vision, {
      baseOptions: { modelAssetPath, delegate: 'CPU' },
      runningMode: 'IMAGE',
      numFaces: 1,
      outputFaceBlendshapes: true
    });
  }
  return faceLandmarker;
}

function sampleSkin(image, landmarks) {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  const center = landmarks[1];
  const left = landmarks[205];
  const right = landmarks[425];
  const samples = [center, left, right].map(point => {
    const x = Math.max(0, Math.min(canvas.width - 1, Math.round(point.x * canvas.width)));
    const y = Math.max(0, Math.min(canvas.height - 1, Math.round(point.y * canvas.height)));
    return ctx.getImageData(x, y, 1, 1).data;
  });
  const rgb = [0, 1, 2].map(channel => Math.round(samples.reduce((sum, pixel) => sum + pixel[channel], 0) / samples.length));
  return '#' + rgb.map(value => value.toString(16).padStart(2, '0')).join('');
}

function estimateFromLandmarks(landmarks, image) {
  const point = (index) => landmarks[index];
  const distance = (a, b) => Math.hypot((a.x - b.x) * image.naturalWidth, (a.y - b.y) * image.naturalHeight);
  const faceWidth = distance(point(234), point(454));
  const faceHeight = distance(point(10), point(152));
  const eyeDistance = distance(point(33), point(263));
  const jawWidth = distance(point(172), point(397));
  const noseWidth = distance(point(129), point(358));
  const ratio = faceWidth / Math.max(faceHeight, 1);
  const eyeRatio = eyeDistance / Math.max(faceWidth, 1);
  const jawRatio = jawWidth / Math.max(faceWidth, 1);
  const noseRatio = noseWidth / Math.max(faceWidth, 1);
  return {
    headWidth: Math.max(0.78, Math.min(1.25, 0.9 + ratio * 0.22)),
    jawWidth: Math.max(0.65, Math.min(1.15, 0.55 + jawRatio * 0.7)),
    faceLength: Math.max(0.82, Math.min(1.2, 1.15 - ratio * 0.28)),
    noseSize: Math.max(0.7, Math.min(1.3, 0.75 + noseRatio * 1.2)),
    eyeRatio
  };
}

$('analyzeButton').addEventListener('click', async () => {
  if (!portraitImage) return;
  $('analyzeButton').disabled = true;
  $('sourceStatus').textContent = 'Analyzing facial landmarks…';
  try {
    const landmarker = await getLandmarker();
    const result = landmarker.detect(portraitImage);
    if (!result.faceLandmarks?.length) {
      $('sourceStatus').textContent = 'No face detected. Try a clear, front-facing portrait.';
      return;
    }
    const landmarks = result.faceLandmarks[0];
    const estimates = estimateFromLandmarks(landmarks, portraitImage);
    for (const id of ['headWidth', 'jawWidth', 'faceLength', 'noseSize']) {
      $(id).value = estimates[id].toFixed(2);
    }
    $('skinColor').value = sampleSkin(portraitImage, landmarks);
    forge.update(readParams());
    $('sourceStatus').textContent = 'Face detected · 478 landmarks · proportions estimated';
    $('modelStatus').textContent = 'ANALYSIS COMPLETE';
  } catch (error) {
    console.error(error);
    $('sourceStatus').textContent = 'Analysis failed. Check your connection and try again.';
    $('modelStatus').textContent = 'ANALYSIS ERROR';
  } finally {
    $('analyzeButton').disabled = false;
  }
});

readParams();
