// Turntable of the procedural operator for the runner-select screen. It owns a
// small transparent canvas and only renders while that screen is showing.
import {
  AmbientLight, DirectionalLight, PerspectiveCamera, Scene, Vector3, WebGLRenderer,
} from "../vendor/three-r180.js";
import { createOperator, updateHumanShell } from "../enemies/human-shells.js";

export function createOperatorFigure() {
  const canvas = document.createElement("canvas");
  canvas.className = "mx-figure";
  let renderer = null, scene, camera, human, actor;
  let style = "warden", running = false, frameId = 0, last = 0, time = 0, width = 0, height = 0;

  function init() {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    scene = new Scene();
    scene.add(new AmbientLight(0xa8b4a0, 1.1));
    const key = new DirectionalLight(0xffffff, 2.4);
    key.position.set(2.5, 5, 4);
    const rim = new DirectionalLight(0xb4ff33, 2.2);
    rim.position.set(-3, 2.2, -3.5);
    scene.add(key, rim);
    camera = new PerspectiveCamera(27, 1, 0.1, 50);
    camera.position.set(0, 1.08, 4.6);
    camera.lookAt(0, 0.98, 0);
    human = createOperator({ id: "figure", style }, 0);
    scene.add(human.group);
    actor = {
      alive: true, mode: "engage", flare: 0, hp: 100, pos: new Vector3(),
      yaw: 0, tyaw: 0, tpitch: 0, hyaw: 0, hpitch: 0, archetype: style,
    };
  }

  function frame(now) {
    if (!running) return;
    frameId = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    time += dt;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    if (w !== width || h !== height) {
      width = w;
      height = h;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    // Slow turntable; the operator keeps scanning with the rifle shouldered.
    actor.tyaw = Math.sin(time * 0.55) * 0.3;
    actor.tpitch = Math.sin(time * 0.41) * 0.1;
    human.group.rotation.y = 0.5 + Math.sin(time * 0.3) * 0.55;
    updateHumanShell(human, dt, actor);
    renderer.render(scene, camera);
  }

  return {
    canvas,
    setStyle(id) {
      style = id;
      if (actor) actor.archetype = id;
    },
    start() {
      if (running) return;
      try {
        if (!renderer) init();
      } catch (error) {
        console.error("[ui] operator figure unavailable", error);
        return;
      }
      running = true;
      last = performance.now();
      frameId = requestAnimationFrame(frame);
    },
    stop() {
      running = false;
      cancelAnimationFrame(frameId);
    },
  };
}
