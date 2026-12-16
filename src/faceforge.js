import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';

export class FaceForge {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#171820');
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.01, 100);
    this.camera.position.set(0, 0.15, 5.8);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.target.set(0, 0, 0);

    this.scene.add(new THREE.HemisphereLight(0xe4eaff, 0x4c3028, 2.1));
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
    this.character.name = 'FaceForgeReconstruction';
    this.scene.add(this.character);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.resize();
    this.animate();
  }

  clearCharacter() {
    this.character.traverse((node) => {
      if (!node.isMesh) return;
      node.geometry?.dispose();
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const material of materials) {
        if (material?.map) material.map.dispose();
        material?.dispose();
      }
    });
    this.character.clear();
  }

  async loadReconstruction({ detailUrl, meshUrl, materialUrl }) {
    this.clearCharacter();
    let object;

    if (detailUrl) {
      object = await new OBJLoader().loadAsync(detailUrl);
      object.traverse((node) => {
        if (!node.isMesh) return;
        if (node.geometry.attributes.color && !node.material?.vertexColors) {
          node.material = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: 0.78,
            side: THREE.DoubleSide
          });
        } else if (node.material) {
          node.material.side = THREE.DoubleSide;
        }
      });
    } else {
      const base = materialUrl.slice(0, materialUrl.lastIndexOf('/') + 1);
      const file = materialUrl.slice(materialUrl.lastIndexOf('/') + 1);
      const materials = await new MTLLoader().setPath(base).loadAsync(file);
      materials.preload();
      for (const material of Object.values(materials.materials)) {
        material.side = THREE.DoubleSide;
        if (material.map) material.map.colorSpace = THREE.SRGBColorSpace;
      }
      object = await new OBJLoader().setMaterials(materials).loadAsync(meshUrl);
    }

    object.name = 'DECA_Face_Mesh';
    const bounds = new THREE.Box3().setFromObject(object);
    const size = bounds.getSize(new THREE.Vector3());
    const center = bounds.getCenter(new THREE.Vector3());
    const scale = 3.15 / Math.max(size.y, 0.001);
    object.scale.setScalar(scale);
    object.position.set(-center.x * scale, -center.y * scale, -center.z * scale);
    this.character.add(object);
    this.controls.target.set(0, 0, 0);
    this.camera.position.set(0, 0.1, 5.6);
    this.controls.update();
    return { vertices: this.countVertices(object), triangles: this.countTriangles(object) };
  }

  countVertices(root) {
    let count = 0;
    root.traverse(node => { if (node.isMesh) count += node.geometry.attributes.position?.count || 0; });
    return count;
  }

  countTriangles(root) {
    let count = 0;
    root.traverse(node => {
      if (node.isMesh) {
        const geometry = node.geometry;
        count += geometry.index ? geometry.index.count / 3 : (geometry.attributes.position?.count || 0) / 3;
      }
    });
    return Math.round(count);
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
    if (!this.character.children.length) throw new Error('There is no reconstructed mesh to export.');
    const exporter = new GLTFExporter();
    const result = await exporter.parseAsync(this.character, {
      binary: true,
      onlyVisible: true,
      trs: false
    });
    const blob = new Blob([result], { type: 'model/gltf-binary' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'faceforge-reconstruction.glb';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  resetView() {
    this.camera.position.set(0, 0.1, 5.6);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.resizeObserver?.disconnect();
    this.controls.dispose();
    this.clearCharacter();
    this.renderer.dispose();
  }
}
