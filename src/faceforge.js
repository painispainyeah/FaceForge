import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

export class FaceForge {
  constructor(container) {
    this.container = container;
    this.params = {
      headWidth: 1, jawWidth: 0.88, faceLength: 1, noseSize: 1,
      skinColor: '#c88f73', hairColor: '#29211f', hairLength: 0.55, hairDensity: 0.55
    };
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#171820');
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
    this.camera.position.set(0, 0.15, 6.4);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.container.appendChild(this.renderer.domElement);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.target.set(0, 0, 0.05);
    this.scene.add(new THREE.HemisphereLight(0xdce6ff, 0x4c3028, 2.0));
    const key = new THREE.DirectionalLight(0xffe1c4, 3.2);
    key.position.set(-3, 4, 5);
    this.scene.add(key);
    const fill = new THREE.DirectionalLight(0x9eb7ff, 1.4);
    fill.position.set(4, 1, 2);
    this.scene.add(fill);
    const rim = new THREE.DirectionalLight(0xffffff, 2.0);
    rim.position.set(0, 3, -4);
    this.scene.add(rim);
    const grid = new THREE.GridHelper(12, 24, 0x454957, 0x292c36);
    grid.position.y = -2.05;
    this.scene.add(grid);
    this.character = new THREE.Group();
    this.character.name = 'FaceForgeCharacter';
    this.scene.add(this.character);
    this.rebuild();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.resize();
    this.animate();
  }

  material(color, roughness = 0.78, metalness = 0) {
    return new THREE.MeshStandardMaterial({ color, roughness, metalness });
  }

  addMesh(geometry, material, position, scale, name) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(...position);
    mesh.scale.set(...scale);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.character.add(mesh);
    return mesh;
  }

  buildHead() {
    const skin = this.material(this.params.skinColor, 0.82);
    const profile = [
      [0.00, -1.72], [0.34, -1.66], [0.58, -1.43], [0.77, -1.05],
      [0.91, -0.55], [0.98, 0.05], [0.94, 0.65], [0.78, 1.18],
      [0.48, 1.55], [0.00, 1.68]
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const geometry = new THREE.LatheGeometry(profile, 48);
    const head = this.addMesh(geometry, skin, [0, 0, 0], [1, 1, 0.82], 'Head');
    const pos = geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const jawT = clamp((0.05 - y) / 1.75, 0, 1);
      const width = this.params.headWidth * (1 - jawT * (1 - this.params.jawWidth));
      pos.setX(i, pos.getX(i) * width);
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
    head.scale.y = this.params.faceLength;

    // Cheek volume and jaw transition.
    this.addMesh(new THREE.SphereGeometry(0.42, 24, 20), skin, [-0.57 * this.params.headWidth, -0.38, 0.39], [0.92, 0.72, 0.42], 'LeftCheek');
    this.addMesh(new THREE.SphereGeometry(0.42, 24, 20), skin, [0.57 * this.params.headWidth, -0.38, 0.39], [0.92, 0.72, 0.42], 'RightCheek');
    this.addMesh(new THREE.SphereGeometry(0.13, 20, 16), skin, [-0.96 * this.params.headWidth, -0.05, 0], [0.72, 1.45, 0.55], 'LeftEar');
    this.addMesh(new THREE.SphereGeometry(0.13, 20, 16), skin, [0.96 * this.params.headWidth, -0.05, 0], [0.72, 1.45, 0.55], 'RightEar');

    const eyeWhite = this.material('#eee9e2', 0.35);
    const irisMat = this.material('#594338', 0.38);
    const pupilMat = this.material('#171318', 0.2);
    for (const side of [-1, 1]) {
      const x = side * 0.39 * this.params.headWidth;
      this.addMesh(new THREE.SphereGeometry(0.17, 24, 18), eyeWhite, [x, 0.34, 0.69], [1.12, 0.63, 0.52], side < 0 ? 'LeftEye' : 'RightEye');
      this.addMesh(new THREE.SphereGeometry(0.075, 20, 16), irisMat, [x, 0.34, 0.775], [1, 1, 0.55], 'Iris');
      this.addMesh(new THREE.SphereGeometry(0.035, 16, 12), pupilMat, [x, 0.34, 0.81], [1, 1, 0.5], 'Pupil');
      const brow = this.addMesh(new THREE.SphereGeometry(0.19, 20, 12), this.material(this.params.hairColor), [x, 0.57, 0.69], [1.15, 0.22, 0.35], 'Eyebrow');
      brow.rotation.z = side * -0.08;
    }

    // Nose bridge, tip and nostril wings.
    const noseScale = this.params.noseSize;
    this.addMesh(new THREE.SphereGeometry(0.13, 20, 18), skin, [0, 0.05, 0.76], [0.72 * noseScale, 1.8 * noseScale, 0.75], 'NoseBridge');
    this.addMesh(new THREE.SphereGeometry(0.16, 24, 18), skin, [0, -0.2, 0.88], [0.95 * noseScale, 0.72 * noseScale, 0.85], 'NoseTip');
    for (const side of [-1, 1]) this.addMesh(new THREE.SphereGeometry(0.075, 16, 12), skin, [side * 0.12 * noseScale, -0.25, 0.83], [1.1, 0.65, 0.8], 'NostrilWing');

    const lip = this.material('#8d4e4b', 0.6);
    this.addMesh(new THREE.SphereGeometry(0.16, 24, 12), lip, [0, -0.66, 0.72], [1.45, 0.32, 0.38], 'UpperLip');
    this.addMesh(new THREE.SphereGeometry(0.15, 24, 12), lip, [0, -0.76, 0.71], [1.3, 0.3, 0.34], 'LowerLip');
    this.addMesh(new THREE.SphereGeometry(0.23, 20, 14), skin, [0, -1.02, 0.5], [1.1, 0.52, 0.55], 'Chin');
  }

  buildHair() {
    const hairMat = this.material(this.params.hairColor, 0.58);
    const cap = this.addMesh(new THREE.SphereGeometry(0.84, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat, [0, 0.63, -0.03], [1.04 * this.params.headWidth, 1.08, 0.88], 'HairCap');
    cap.rotation.x = -0.08;
    const strandCount = Math.round(35 + this.params.hairDensity * 110);
    const length = this.params.hairLength * 0.95;
    const points = [];
    for (let i = 0; i < strandCount; i++) {
      const theta = (i / strandCount) * Math.PI * 2;
      const startY = 0.9 + Math.sin(theta * 2.1) * 0.13;
      const start = new THREE.Vector3(Math.cos(theta) * 0.72, startY, Math.sin(theta) * 0.65 - 0.02);
      const end = new THREE.Vector3(Math.cos(theta) * (0.78 + length * 0.12), startY - length, Math.sin(theta) * (0.72 + length * 0.12) - 0.02);
      const mid = start.clone().lerp(end, 0.55);
      mid.x += Math.sin(theta * 3) * 0.08;
      mid.z += Math.cos(theta * 2) * 0.08;
      points.push(start, mid, end);
    }
    const positions = [];
    for (let i = 0; i < points.length; i += 3) {
      const curve = new THREE.QuadraticBezierCurve3(points[i], points[i + 1], points[i + 2]);
      const samples = curve.getPoints(5);
      for (let j = 0; j < samples.length - 1; j++) positions.push(samples[j].x, samples[j].y, samples[j].z, samples[j + 1].x, samples[j + 1].y, samples[j + 1].z);
    }
    const lineGeometry = new THREE.BufferGeometry();
    lineGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const lines = new THREE.LineSegments(lineGeometry, new THREE.LineBasicMaterial({ color: this.params.hairColor }));
    lines.name = 'HairStrands';
    this.character.add(lines);
  }

  rebuild() {
    while (this.character.children.length) {
      const child = this.character.children.pop();
      this.character.remove(child);
      child.geometry?.dispose();
      if (Array.isArray(child.material)) child.material.forEach(m => m.dispose());
      else child.material?.dispose();
    }
    this.buildHead();
    this.buildHair();
  }

  update(params = {}) {
    this.params = { ...this.params, ...params };
    this.rebuild();
  }

  resize() {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height, false);
  }

  animate() {
    this.frame = requestAnimationFrame(() => this.animate());
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  async exportGLB() {
    const exporter = new GLTFExporter();
    const result = await exporter.parseAsync(this.character, { binary: true, onlyVisible: true });
    const blob = new Blob([result], { type: 'model/gltf-binary' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'faceforge-character.glb';
    link.click();
    URL.revokeObjectURL(url);
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.resizeObserver?.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
  }
}
