// The lobby's group portrait: both squads, three operators each, on one stage. It owns a transparent
// canvas (the lobby draws its backdrop behind it) and renders only while the lobby shows. The lobby
// says who stands where with `set()`, and hands over the HTML captions the stage keeps pinned
// under the figures with `bind()`.
import {
  AmbientLight, CanvasTexture, Color, DirectionalLight, Group, Mesh, MeshBasicMaterial,
  PerspectiveCamera, PlaneGeometry, Scene, Source, Vector3, WebGLRenderer,
} from "../vendor/three-r180.js";
import { applySquadDetail } from "../enemies/bodies/squad-detail.js";
import { releaseSquadGpu } from "../enemies/bodies/squad-models.js";
import { createOperator, updateHumanShell } from "../enemies/human-shells.js";
import { houndDisplayGun } from "../weapons/hound-guns.js";
import { portraitPose } from "./portrait-poses.js";
import { squadColour } from "./squad-colours.js";
import { ARSENAL, buildWeaponModel } from "../weapons/arsenal.js";

// Where each seat stands, per squad: [x, z]. Seat 0 leads from the middle, a step forward; it
// stands a little inside the midpoint so that, seen in perspective, the three are evenly spaced.
const SPOTS = [
  [[-1.56, 0.5], [-0.73, -0.2], [-2.72, -0.3]],
  [[1.56, 0.5], [0.73, -0.2], [2.83, -0.3]],
];
// The camera backs off until the line-up (LINE metres wide, captions included) fits what a side
// panel leaves free, and never comes closer than `near`.
const CAMERA = { fov: 25, height: 1.34, near: 7.2, lookY: 0.82 };
const LINE = 6.9;
const HALF_TAN = Math.tan((CAMERA.fov * Math.PI) / 360);

// The lobby owns a second WebGL context. Upload the same GLB materials with
// smaller image sources here, leaving full-size textures for first person.
// Many parts and both squads share the same maps.
const portraitMaterials = new WeakMap(), portraitImages = new WeakMap();
function portraitMaterial(original) {
  if (portraitMaterials.has(original)) return portraitMaterials.get(original);
  const material = original.clone();
  for (const [key, texture] of Object.entries(original)) {
    if (!texture?.isTexture || !texture.image) continue;
    const image = texture.image;
    const scale = 512 / Math.max(image.width, image.height);
    if (scale >= 1) continue;
    if (!portraitImages.has(image)) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
      portraitImages.set(image, new Source(canvas));
    }
    const copy = texture.clone();
    copy.source = portraitImages.get(image);
    copy.needsUpdate = true;
    material[key] = copy;
  }
  portraitMaterials.set(original, material);
  return material;
}

// One look for each mode of the room: the light the squads stand in and the floor under them.
// bounty: a side key with cool fill on the blue shells. skirmish: hard cold light from straight
// above, dark at eye level, the squads' own colours strong at their backs.
const MOODS = {
  bounty: { ambient: [0xc4d3ff, 1.22], key: [0xf6fbff, 2.5], at: [3.6, 3.8, 6], rim: 1.8, floor: "dots" },
  skirmish: { ambient: [0x8f8cd6, 0.86], key: [0xe4e0ff, 3.35], at: [0.4, 8.5, 2.6], rim: 2.45, floor: "rings" },
};
// The red shell needs a neutral key to keep white details clean in both modes.
const HOUND_LIGHTS = {
  bounty: { ambient: [0xd8dce7, 0.97], key: [0xfffafb, 2.55], at: [-3, 4, 6], rim: 3.25 },
  skirmish: { ambient: [0xb8bdcf, 0.84], key: [0xf3f5ff, 3.4], at: [-1, 8, 3.5], rim: 4.3 },
};

function floorTexture(kind) {
  const size = 512, canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d"), mid = size / 2;
  const [r, gr, b] = kind === "dots" ? [255, 226, 150] : [178, 160, 255];
  const tone = (alpha) => `rgba(${r},${gr},${b},${alpha})`;
  const fade = g.createRadialGradient(mid, mid, size * 0.08, mid, mid, mid);
  fade.addColorStop(0, tone(0.4));
  fade.addColorStop(0.55, tone(0.17));
  fade.addColorStop(1, tone(0));
  g.fillStyle = g.strokeStyle = fade;
  if (kind === "dots") for (let y = 8; y < size; y += 16) for (let x = 8; x < size; x += 16) g.fillRect(x - 1, y - 1, 2, 2);
  else {
    // a target: rings, broken at the diagonals, and the line between the two sides
    g.lineWidth = 2;
    for (let radius = 34; radius < mid; radius += 34) for (let part = 0; part < 4; part++) {
      g.beginPath();
      g.arc(mid, mid, radius, part * Math.PI / 2 + 0.12, (part + 1) * Math.PI / 2 - 0.12);
      g.stroke();
    }
    g.fillRect(mid - 2, 0, 4, size);
  }
  // A single shared floor. Re-tint the printed marks beyond the centre line.
  const wash = g.createLinearGradient(mid, 0, mid + size * 0.08, 0);
  wash.addColorStop(0, tone(1));
  wash.addColorStop(1, squadColour("hounds"));
  g.globalCompositeOperation = "source-in";
  g.fillStyle = wash;
  g.fillRect(0, 0, size, size);
  const texture = new CanvasTexture(canvas);
  texture.anisotropy = 4;
  return texture;
}

export function createSquadStage(onWeapons = () => {}, quality = () => "high") {
  const canvas = document.createElement("canvas");
  canvas.className = "lb-stage-canvas";
  canvas.setAttribute("aria-hidden", "true");
  // slices of the last frame, put down a little off (glitch): a plain 2D canvas over the picture
  const overlay = document.createElement("canvas");
  overlay.className = "lb-stage-canvas";
  overlay.setAttribute("aria-hidden", "true");
  let slip = null;
  const figures = new Map(); // key -> figure
  const point = new Vector3();
  const stages = [], floors = {};
  let renderer = null, camera, running = false, frameId = 0, last = 0, width = 0, height = 0;
  let inset = 0, shown = { inset: 0, zoom: 1 };
  let plates = new Map(), host = null;
  // reduced motion: the camera cuts instead of gliding
  const calm = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
  let pending = null;
  let mood = "bounty", flash = 0;
  let owned = false; // the suits' textures on the GPU are this context's, not the field's
  let turn = 0; // counts prime() and start(): a prime() that something came after stops where it is
  let waiting = []; // those waiting for every figure to be dressed and armed (or to have failed)

  function init() {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    // Share the camera, depth buffer and canvas, but keep each light rig local to its trio.
    renderer.autoClear = false;
    for (const side of [-1, 1]) {
      const scene = new Scene();
      const ambient = new AmbientLight(), key = new DirectionalLight(), rim = new DirectionalLight();
      rim.position.set(side * 7, 2.4, -3);
      scene.add(ambient, key, rim);
      stages.push({ scene, ambient, key, rim, moods: side < 0 ? MOODS : HOUND_LIGHTS });
    }
    camera = new PerspectiveCamera(CAMERA.fov, 1, 0.1, 80);
    for (const kind of ["dots", "rings"]) {
      const floor = new Mesh(new PlaneGeometry(13, 13), new MeshBasicMaterial({ map: floorTexture(kind), transparent: true, depthWrite: false }));
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(0, -0.002, -0.6);
      stages[0].scene.add(floor);
      floors[kind] = floor;
    }
    lightTowards(1);
    if (pending) apply(pending);
  }

  // Move the light `k` (0..1) of the way to the mood's.
  const tint = new Color(), spot = new Vector3();
  function lightTowards(k) {
    const mix = (from, target) => from + (target - from) * k;
    for (const { ambient, key, rim, moods } of stages) {
      const to = moods[mood];
      ambient.color.lerp(tint.set(to.ambient[0]), k);
      ambient.intensity = mix(ambient.intensity, to.ambient[1]);
      key.color.lerp(tint.set(to.key[0]), k);
      key.intensity = mix(key.intensity, to.key[1] * (1 + flash * 1.6));
      key.position.lerp(spot.set(...to.at), k);
      rim.intensity = mix(rim.intensity, to.rim * (1 + flash * 1.2));
    }
    for (const [kind, floor] of Object.entries(floors)) {
      floor.material.opacity = mix(floor.material.opacity, kind === MOODS[mood].floor ? 1 : 0);
      floor.visible = floor.material.opacity > 0.01;
    }
  }

  // Bands of the frame just drawn, repeated a few pixels to the side for a moment.
  function drawSlip() {
    const g = overlay.getContext("2d");
    if (overlay.width !== canvas.width || overlay.height !== canvas.height) {
      overlay.width = canvas.width;
      overlay.height = canvas.height;
    } else g.clearRect(0, 0, overlay.width, overlay.height);
    if (slip.frames-- <= 0) {
      slip = null;
      overlay.width = overlay.height = 0;
      return;
    }
    for (const band of slip.bands) {
      const y = Math.round(band.y * canvas.height), h = Math.max(2, Math.round(band.h * canvas.height));
      g.drawImage(canvas, 0, y, canvas.width, h, Math.round(band.dx * (slip.frames % 4 < 2 ? 1 : -0.6)), y, canvas.width, h);
    }
  }

  function takeOver() {
    if (!owned) releaseSquadGpu();
    owned = true;
  }

  function makeFigure(slot) {
    const holder = new Group();
    holder.visible = false;
    const [x, z] = SPOTS[slot.team][slot.seat];
    holder.position.set(x, 0, z);
    stages[slot.team].scene.add(holder);
    return {
      holder, human: null, style: null, weapon: null, request: 0, slot,
      actor: { alive: true, anim: { portrait: true }, mode: "idle", flare: 0, hp: 100, pos: new Vector3(x, 0, z), yaw: 0, tyaw: 0, tpitch: 0, hyaw: 0, hpitch: 0, archetype: slot.style },
      salute: 0,
    };
  }

  function syncFigures() {
    let ready = 0, failed = false;
    for (const figure of figures.values()) {
      if (figure.failed || figure.lookFailed) failed = true;
      // Wait for the first gun too, but keep a dressed operator on kit changes.
      const equipped = figure.human.weaponId === figure.weapon;
      if (figure.loadingLook || figure.lookFailed) figure.holder.visible = false;
      else if (equipped || figure.failed) figure.holder.visible = true;
      if (figure.holder.visible && equipped) ready++;
    }
    onWeapons(ready / Math.max(1, figures.size), failed);
    if (complete()) for (const done of waiting.splice(0)) done();
  }

  // Is there anything on the stage still to come?
  function complete() {
    for (const figure of figures.values())
      if (figure.loadingLook || (!figure.failed && figure.human?.weaponId !== figure.weapon)) return false;
    return figures.size > 0;
  }

  function watchLook(figure) {
    figure.lookFailed = false;
    const loading = figure.loadingLook = figure.human.lookReady;
    loading?.then((ok) => {
      if (figures.get(figure.slot.key) !== figure || figure.loadingLook !== loading) return;
      figure.loadingLook = null;
      figure.lookFailed = !ok;
      syncFigures();
    });
  }

  // Failed seats are tried again only on the way into the lobby, never on every room refresh.
  function retryLooks() {
    for (const figure of figures.values()) {
      if (!figure.lookFailed) continue;
      figure.human.reloadLook();
      watchLook(figure);
    }
  }

  async function equip(figure, slot, prop) {
    // Remove the old gun immediately. A delayed response must never dress a
    // replacement player with the previous occupant's kit.
    figure.human.setWeapon(null);
    const weapon = figure.weapon = prop ?? slot.weapon;
    figure.failed = false;
    const request = ++figure.request;
    const current = () => figures.get(slot.key) === figure && figure.request === request;
    try {
      let model;
      if (prop) {
        model = await houndDisplayGun(prop);
      } else {
        const def = ARSENAL.find((entry) => entry.id === weapon);
        if (!def) throw new Error(`Unknown kit primary: ${weapon}`);
        model = await buildWeaponModel(def, { allowProxy: false });
      }
      if (!current()) return;
      if (!prop) model.root.traverse((part) => {
        if (part.isMesh) part.material = portraitMaterial(part.material);
      });
      figure.human.setWeapon(weapon, model);
    } catch (error) {
      if (!current()) return;
      figure.failed = true;
      console.warn(`[lobby] ${weapon} unavailable`, error);
    }
    syncFigures();
  }

  // slots: [{ key, team: 0 | 1, seat: 0..2, style, weapon, color, ready, me, own }]
  function apply(slots) {
    const seen = new Set();
    for (const slot of slots) {
      seen.add(slot.key);
      let figure = figures.get(slot.key);
      if (!figure) figures.set(slot.key, (figure = makeFigure(slot)));
      if (figure.style !== slot.style || figure.tint !== slot.color) {
        const team = new Color(slot.color).getHex();
        if (figure.human) figure.human.setStyle(slot.style, team);
        else {
          figure.human = createOperator({ id: slot.key, style: slot.style, team, unarmed: true }, slot.team * 3 + slot.seat);
          figure.holder.add(figure.human.group);
        }
        figure.style = slot.style;
        figure.tint = slot.color;
        figure.actor.archetype = slot.style;
        watchLook(figure);
      }
      const pose = portraitPose(slot.team, slot.seat, slot.weapon);
      figure.actor.anim.portraitPose = pose;
      figure.human.group.rotation.y = pose.turn;
      if (figure.weapon !== (pose.prop ?? slot.weapon) || figure.failed) equip(figure, slot, pose.prop);
      if (!pose.prop && slot.ready && !figure.slot.ready && figure.seen) figure.salute = calm.matches ? 0 : 1.1;
      figure.seen = true;
      figure.slot = slot;
      stages[slot.team].rim.color.set(slot.color);
    }
    for (const [key, figure] of figures) {
      if (seen.has(key)) continue;
      figure.holder.removeFromParent();
      figures.delete(key);
    }
    syncFigures();
  }

  function place(element, x, y, z) {
    if (!element) return;
    point.set(x, y, z).project(camera);
    const px = (point.x * 0.5 + 0.5) * width, py = (-point.y * 0.5 + 0.5) * height;
    element.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
  }

  function frame(now) {
    if (!running) return;
    frameId = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w && h) paint(dt, w, h);
  }

  const rest = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

  // Until the GPU is through with everything it was given.
  async function drawn() {
    const gl = renderer.getContext(), fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    for (let i = 0; i < 200 && fence; i++) {
      const state = gl.clientWaitSync(fence, 0, 0);
      if (state !== gl.TIMEOUT_EXPIRED) break;
      await rest(10);
    }
    gl.deleteSync(fence);
  }

  function paint(dt, w, h) {
    const tier = quality();
    const ratio = Math.min(tier === "low" ? 1 : tier === "medium" ? 1.5 : 2, window.devicePixelRatio || 1);
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
    if (w !== width || h !== height) {
      width = w;
      height = h;
      renderer.setSize(w, h, false);
      shown.inset = -1; // force a camera update
    }
    // A side panel covers `inset` pixels on the left: slide the squads into what is left and pull
    // back so all six still fit.
    const ease = calm.matches ? 1 : 1 - Math.exp(-dt * 9);
    const target = Math.min(inset, width * 0.6);
    const next = shown.inset < 0 ? target : shown.inset + (target - shown.inset) * ease;
    if (Math.abs(next - shown.inset) > 0.05 || shown.aspect !== width / height) {
      shown.inset = Math.abs(next - target) < 0.3 ? target : next;
      shown.aspect = width / height;
      const free = (width - shown.inset) / width;
      const distance = Math.max(CAMERA.near, LINE / (2 * HALF_TAN * shown.aspect * free));
      camera.aspect = shown.aspect;
      camera.position.set(0, CAMERA.height, distance);
      camera.lookAt(0, CAMERA.lookY, 0);
      // At the closest framing, the front row leaves 18% below the feet.
      // Reserve space for the taller READY plate on short windows.
      const lift = Math.max(0, 116 - height * 0.18);
      camera.setViewOffset(width, height, -shown.inset / 2, lift - height * 0.02, width, height);
      camera.updateProjectionMatrix();
      if (host) {
        // captions size themselves from how many pixels a metre takes
        const metre = height / (2 * HALF_TAN * distance);
        host.style.setProperty("--lb-m", `${metre.toFixed(1)}px`);
        host.toggleAttribute("data-compact", metre < 132);
      }
    }
    for (const figure of figures.values()) {
      const { actor, human } = figure;
      if (!human) continue;
      const pose = actor.anim.portraitPose;
      figure.salute = Math.max(0, figure.salute - dt);
      actor.mode = figure.salute > 0 ? "engage" : "idle";
      actor.tyaw = pose.chest;
      actor.hyaw = pose.look;
      actor.hpitch = pose.chin;
      updateHumanShell(human, calm.matches ? 0 : dt, actor);
      applySquadDetail(human, tier);
    }
    if (flash > 0) flash = Math.max(0, flash - dt * 2.2);
    lightTowards(calm.matches ? 1 : 1 - Math.exp(-dt * 10));
    renderer.clear();
    for (const { scene } of stages) renderer.render(scene, camera);
    if (slip) drawSlip(); // in the task that drew the frame: its pixels are gone afterwards
    for (const [key, figure] of figures) {
      const p = figure.holder.position;
      place(plates.get(key), p.x, 0, p.z + 0.25);
    }
  }

  return {
    canvas,
    overlay,
    // "bounty" | "skirmish". now: no fade and no flash (the lobby opens in this look)
    setMood(next, now = false) {
      if (!MOODS[next]) return;
      const changed = next !== mood;
      mood = next;
      if (now || calm.matches) {
        flash = 0;
        if (renderer) lightTowards(1);
      } else if (changed) flash = 1;
    },
    // A slice of the picture slips for a few frames.
    glitch() {
      if (!running || calm.matches) return;
      slip = { frames: 9, bands: Array.from({ length: 3 }, () => ({ y: 0.12 + Math.random() * 0.55, h: 0.012 + Math.random() * 0.035, dx: (Math.random() < 0.5 ? -1 : 1) * (8 + Math.random() * 16) })) };
    },
    set(slots) {
      pending = slots;
      if (renderer) apply(slots);
    },
    // captions: Map(key -> element) pinned under each figure; element: gets --lb-m (pixels per
    // metre) and data-compact when the figures are small
    bind(captions, element) {
      plates = captions;
      host = element || null;
    },
    setInset(pixels) {
      inset = Math.max(0, pixels || 0);
    },
    // Get the picture `set()` asked for ready while the stage is still out of sight: everybody
    // dressed and armed, shaders compiled, textures on the GPU, one frame drawn at `w` x `h`.
    // Resolves when start() can show all of it in its first frame. `gap`: ms left between one
    // texture and the next, for whatever else is on the screen.
    async prime(w, h, gap = 0) {
      if (running) return;
      const mine = ++turn;
      takeOver();
      if (!renderer) init();
      else retryLooks();
      if (!complete()) await new Promise((done) => waiting.push(done));
      // One picture at a time (a 2K map takes some 50 ms), so that the title goes on moving. The
      // guns' many materials have a texture each, of the same few pictures: once per picture.
      const maps = new Map();
      for (const { scene } of stages) scene.traverse((part) => {
        for (const material of [part.material].flat()) for (const value of Object.values(material || {})) if (value?.isTexture) maps.set(value.source, value);
      });
      for (const map of maps.values()) {
        await rest(gap);
        if (mine !== turn) return; // started without waiting for this, or asked for again
        renderer.initTexture(map);
      }
      await Promise.all(stages.map(({ scene }) => renderer.compileAsync(scene, camera)));
      if (mine !== turn) return;
      paint(0, w, h);
      await drawn();
    },
    start() {
      if (running) return true;
      turn++;
      try {
        takeOver();
        if (!renderer) init();
        else retryLooks();
      } catch (error) {
        console.error("[ui] squad stage unavailable", error);
        return false;
      }
      running = true;
      last = performance.now();
      frameId = requestAnimationFrame(frame);
      return true;
    },
    stop() {
      if (!running) return;
      running = false;
      cancelAnimationFrame(frameId);
      releaseSquadGpu();
      owned = false;
      // Retain the context for a fast return, but shrink its multisampled back buffer.
      renderer.setSize(1, 1, false);
      width = height = 0;
    },
  };
}
