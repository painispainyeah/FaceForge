# FaceForge

FaceForge is a browser-based prototype for turning a single portrait into an editable procedural 3D head. It uses Three.js for the viewport and MediaPipe Face Landmarker for approximate facial proportion measurements.

## Requirements

- Node.js 20 or newer
- A modern browser with WebGL
- Internet access on first portrait analysis to load the MediaPipe WASM runtime and landmark model

## Run locally

```powershell
npm install
npm run dev
```

Open the local URL printed by Vite, normally http://127.0.0.1:5173.

## Current prototype features

- Interactive Three.js character viewport with orbit and zoom controls
- Procedural head, eyes, brows, nose, ears, lips and simple hair geometry
- Portrait upload and MediaPipe face landmark analysis
- Approximate head, jaw, face-length and nose proportion estimation
- Editable skin and hair colors, hair length and hair density
- GLB export

## Current limitations

This is an early procedural approximation, not an identity-preserving 3D scan. The detected landmarks only drive a few coarse shape parameters. The current head topology is assembled from simple primitives and a lathed profile; it does not have production facial topology, UV texture projection, realistic skin shading, a facial animation rig, or hair simulation. Hair is static geometry.

The next major milestone is replacing the generic head with a fitted FLAME identity mesh, then adding texture projection and a facial blendshape/rig pipeline. The UI is intentionally standalone and does not require Unreal Engine.

## Project structure

- `index.html` - application shell
- `src/main.js` - UI, portrait analysis and control wiring
- `src/faceforge.js` - Three.js procedural character and GLB export
- `src/style.css` - workspace styling
