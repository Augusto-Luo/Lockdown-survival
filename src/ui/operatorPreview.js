// Rotating 3D operator preview for the stash screen (Tripo-generated GLBs).
import {
  AmbientLight,
  Box3,
  DirectionalLight,
  Group,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from "../vendor/three-r180.js";
import { GLTFLoader } from "../vendor/GLTFLoader.js";

export function createOperatorPreview(canvas) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  const scene = new Scene();
  const camera = new PerspectiveCamera(35, 2, 0.05, 50);
  camera.position.set(0, 1.15, 3.4);
  camera.lookAt(0, 0.95, 0);
  scene.add(new AmbientLight(0x8090a0, 0.85));
  const key = new DirectionalLight(0xffffff, 1.7);
  key.position.set(2, 3, 2);
  scene.add(key);
  const rim = new DirectionalLight(0xb8ff2e, 1.1);
  rim.position.set(-2, 2, -2);
  scene.add(rim);

  const loader = new GLTFLoader();
  let current = null;
  let currentId = null;
  let running = false;
  let raf = 0;

  function resize() {
    const w = canvas.clientWidth || 320;
    const h = canvas.clientHeight || 240;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  async function show(id) {
    if (currentId === id) return;
    currentId = id;
    let gltf = null;
    try {
      gltf = await loader.loadAsync(`/operators/${id}.glb`);
    } catch {
      return; // model not generated yet: keep the previous one
    }
    if (currentId !== id) return;
    if (current) scene.remove(current);
    current = new Group();
    current.add(gltf.scene);
    const box = new Box3().setFromObject(gltf.scene);
    const size = box.getSize(new Vector3());
    const scale = 1.8 / Math.max(0.01, size.y);
    current.scale.setScalar(scale);
    const center = box.getCenter(new Vector3());
    current.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
    scene.add(current);
    resize();
  }

  function tick() {
    if (!running) return;
    if (current) current.rotation.y += 0.012;
    renderer.render(scene, camera);
    raf = requestAnimationFrame(tick);
  }

  return {
    show,
    start() {
      if (running) return;
      running = true;
      resize();
      tick();
    },
    stop() {
      running = false;
      cancelAnimationFrame(raf);
    },
  };
}
