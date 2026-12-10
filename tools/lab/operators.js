// Dev-only viewer: every operator clip side by side. Open
// /tools/lab/operators.html?clip=walk&t=1.2 to freeze a single clip at a time.
import {
  AmbientLight, Color, DirectionalLight, GridHelper, PerspectiveCamera, Scene, Vector3, WebGLRenderer,
} from "../../src/vendor/three-r180.js";
import { createOperator, updateHumanShell } from "../../src/enemies/human-shells.js";

const params = new URLSearchParams(location.search);
const canvas = document.getElementById("c");
const renderer = new WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
const scene = new Scene();
scene.background = new Color(0x0a0c0e);
scene.add(new AmbientLight(0x90a0b0, 0.9));
const sun = new DirectionalLight(0xffffff, 2.2);
sun.position.set(3, 6, 4);
scene.add(sun);
scene.add(new GridHelper(40, 40, 0x2a3a1a, 0x1a2024));
const camera = new PerspectiveCamera(32, 1, 0.1, 100);

const CLIPS = {
  idle: (e) => {},
  walk: (e, dt) => { e.pos.z += 1.5 * dt; },
  run: (e, dt) => { e.pos.z += 5.6 * dt; },
  strafe: (e, dt) => { e.mode = "engage"; e.pos.x -= 1.3 * dt; },
  aim: (e, dt, t) => { e.mode = "engage"; e.tyaw = Math.sin(t * 0.8) * 0.5; e.tpitch = Math.sin(t * 0.6) * 0.25; },
  fire: (e, dt, t) => { e.mode = "engage"; if ((t * 9) % 1 < 0.2) e.flare = 1; e.flare = Math.max(0, e.flare - dt * 2); },
  reload: (e, dt, t) => { e.mode = "engage"; e.anim = { reload: (t / 2.4) % 1 }; },
  cover: (e, dt, t) => { e.mode = "engage"; e.anim = { crouch: 1, peek: Math.sin(t * 1.2) > 0.3 ? 1 : 0 }; },
  melee: (e, dt, t) => { e.mode = "engage"; const p = (t / 1.4) % 1; e.es = p < 0.2 ? "wind" : p < 0.35 ? "lunge" : "move"; },
  hit: (e, dt, t) => { e.mode = "engage"; if (Math.floor(t / 1.2) !== e._hit) { e._hit = Math.floor(t / 1.2); e.hp -= 25; } },
  death0: (e, dt, t) => { e.dieRoll = 0.3; e.alive = (t % 4) < 0.8; if (e.alive) e.hp = 100; },
  death1: (e, dt, t) => { e.dieRoll = -0.301; e.alive = (t % 4) < 0.8; if (e.alive) e.hp = 100; },
  death2: (e, dt, t) => { e.dieRoll = 0.302; e.alive = (t % 4) < 0.8; if (e.alive) e.hp = 100; },
};
const STYLES = ["scav", "raider", "heavy", "guard", "boss", "warden", "ghost", "quartermaster"];
const only = params.get("clip");
const names = only ? only.split(",") : Object.keys(CLIPS);
const labels = document.getElementById("labels");
const actors = names.map((name, index) => {
  const human = createOperator({ id: name, style: "raider" }, index);
  const enemy = { alive: true, mode: "patrol", flare: 0, hp: 100, pos: new Vector3(), yaw: 0, tyaw: 0, tpitch: 0, hyaw: 0, hpitch: 0,
    archetype: params.get("style") || STYLES[index % STYLES.length] };
  const x = (index - (names.length - 1) / 2) * 1.5;
  human.group.position.set(x, 0, 0);
  human.group.rotation.y = Number(params.get("yaw") ?? 0.6);
  scene.add(human.group);
  const label = document.createElement("span");
  label.textContent = `${name} / ${enemy.archetype}`;
  labels.append(label);
  return { name, human, enemy, label, x };
});
const span = Math.max(4, names.length * 1.5);
camera.position.set(0, 1.5, span * 1.15 + 2.2);
camera.lookAt(0, 0.9, 0);

let t = 0;
function step(dt) {
  t += dt;
  for (const actor of actors) {
    actor.enemy.anim = undefined;
    actor.enemy.es = "move";
    actor.enemy.mode = "patrol";
    CLIPS[actor.name](actor.enemy, dt, t);
    updateHumanShell(actor.human, dt, actor.enemy);
  }
}
function draw() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.render(scene, camera);
  const v = new Vector3();
  for (const actor of actors) {
    v.set(actor.x, -0.08, 0).project(camera);
    actor.label.style.left = `${(v.x * 0.5 + 0.5) * w}px`;
    actor.label.style.top = `${(-v.y * 0.5 + 0.5) * h}px`;
  }
}
const freeze = params.get("t");
if (freeze != null) {
  for (let i = 0; i < Number(freeze) * 60; i++) step(1 / 60);
  draw();
  window.__lab = { step, draw, actors, renderer };
} else {
  let last = performance.now();
  const loop = (now) => {
    step(Math.min(0.05, (now - last) / 1000));
    last = now;
    draw();
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  window.__lab = { step, draw, actors, renderer };
}
