// The free camera of a player who is out of a match that goes on (src/raid/raid.js: afterlife).
//
// It flies where it looks, through walls: a spectator is nobody's body. W A S D along the view,
// Space up, C or Ctrl down, Shift fast, F to the next unit still standing. The player's own
// camera code is switched off for as long as this one holds the view (player.detached).
import { Euler, Vector3 } from "../vendor/three-r180.js";

export const SPECTATE = Object.freeze({
  speed: 9, // metres a second
  fast: 3, // times that, with Shift held
  lift: 7, // Space and C, metres a second
  ease: 9, // how fast the camera takes its new speed, 1 / seconds
  pitch: 1.5, // radians up or down
  rise: 2.4, // metres above the place the player fell, where the camera starts
  behind: 3.4, // metres behind a unit the camera jumps to
  above: 1.9, // and above its feet
  margin: 140, // metres past the arena on every side
  floor: -16, // lowest the camera goes: under the hall floor
  ceiling: 120, // and highest
});

// Where the camera may be, from the arena's own box ({ minX, maxX, minZ, maxZ }).
export function spectateBox(arena, tune = SPECTATE) {
  return {
    minX: arena.minX - tune.margin, maxX: arena.maxX + tune.margin,
    minZ: arena.minZ - tune.margin, maxZ: arena.maxZ + tune.margin,
    minY: tune.floor, maxY: tune.ceiling,
  };
}

// One step of the flight, on plain numbers (tests/spectate.test.mjs).
// state: { pos: [x, y, z], vel: [x, y, z], yaw, pitch }; keys: { forward, back, left, right, up, down, fast };
// look: { dx, dy } in radians, as the input gives them.
export function flyStep(state, keys, look, dt, box, tune = SPECTATE) {
  state.yaw -= look.dx || 0;
  state.pitch = Math.max(-tune.pitch, Math.min(tune.pitch, state.pitch - (look.dy || 0)));
  const ahead = (keys.forward ? 1 : 0) - (keys.back ? 1 : 0);
  const side = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  const lift = (keys.up ? 1 : 0) - (keys.down ? 1 : 0);
  const cp = Math.cos(state.pitch), sp = Math.sin(state.pitch), sy = Math.sin(state.yaw), cy = Math.cos(state.yaw);
  // forward is where the camera looks; strafing stays level
  let x = -sy * cp * ahead + cy * side;
  let y = sp * ahead;
  let z = -cy * cp * ahead - sy * side;
  const length = Math.hypot(x, y, z);
  const speed = tune.speed * (keys.fast ? tune.fast : 1);
  if (length > 1) { x /= length; y /= length; z /= length; }
  const want = [x * speed, y * speed + lift * tune.lift * (keys.fast ? tune.fast : 1), z * speed];
  const k = 1 - Math.exp(-tune.ease * dt);
  for (let i = 0; i < 3; i++) {
    state.vel[i] += (want[i] - state.vel[i]) * k;
    state.pos[i] += state.vel[i] * dt;
  }
  const clamp = (i, low, high) => {
    if (state.pos[i] < low) { state.pos[i] = low; state.vel[i] = Math.max(0, state.vel[i]); }
    else if (state.pos[i] > high) { state.pos[i] = high; state.vel[i] = Math.min(0, state.vel[i]); }
  };
  clamp(0, box.minX, box.maxX);
  clamp(1, box.minY, box.maxY);
  clamp(2, box.minZ, box.maxZ);
  return state;
}

// Behind and above a unit, looking at it: where F puts the camera.
// unit: { pos: { x, y, z }, yaw } (yaw as the bodies keep it: 0 faces +z).
export function seatBehind(unit, tune = SPECTATE) {
  const yaw = Number.isFinite(unit.yaw) ? unit.yaw : 0;
  const pos = [unit.pos.x - Math.sin(yaw) * tune.behind, unit.pos.y + tune.above, unit.pos.z - Math.cos(yaw) * tune.behind];
  const dx = unit.pos.x - pos[0], dy = unit.pos.y + 1.2 - pos[1], dz = unit.pos.z - pos[2];
  return { pos, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
}

// host: the element the bar goes in. targets(): the units F steps through, in order:
// [{ name, team, pos, yaw }]. status(): the line on the right of the bar.
export function createSpectator(context, { host, arena, targets = () => [], status = () => "" }) {
  const { camera, input, player } = context;
  const whole = spectateBox(arena);
  let box = whole;
  const state = { pos: [0, 0, 0], vel: [0, 0, 0], yaw: 0, pitch: 0 };
  const euler = new Euler(0, 0, 0, "YXZ"), from = new Vector3();
  let active = false, index = -1, statusAt = 0, flash = 0;

  const bar = document.createElement("div");
  bar.className = "ax-watch";
  bar.hidden = true;
  bar.innerHTML = `<b class="ax-watch-tag">SPECTATING<i>自由视角观战</i></b>
    <span class="ax-watch-keys"><kbd>W A S D</kbd>飞行<kbd>空格</kbd>升<kbd>C</kbd>降<kbd>Shift</kbd>加速<kbd>F</kbd>下一名存活者<kbd>Esc</kbd>返回</span>
    <span class="ax-watch-who" data-w="who"></span><span class="ax-watch-status" data-w="status"></span>`;
  host.appendChild(bar);
  const who = bar.querySelector('[data-w="who"]'), line = bar.querySelector('[data-w="status"]');

  function place() {
    camera.position.set(state.pos[0], state.pos[1], state.pos[2]);
    camera.rotation.set(state.pitch, state.yaw, 0, "YXZ");
    const fov = player.baseFov || 75;
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
  }

  function start() {
    if (active) return;
    active = true;
    index = -1;
    // from where the player's own camera was left, lifted clear of the body
    euler.setFromQuaternion(camera.quaternion, "YXZ");
    from.copy(camera.position);
    state.pos = [from.x, from.y + SPECTATE.rise, from.z];
    state.vel = [0, 0, 0];
    state.yaw = euler.y;
    state.pitch = -0.12; // the death camera lies on its side: start level, a little down
    player.detached = true;
    who.textContent = "";
    line.textContent = status();
    bar.hidden = false;
    place();
  }

  function stop() {
    if (!active) return;
    active = false;
    bar.hidden = true;
  }

  // The next unit still standing, own squad first (the order targets() gives).
  function next() {
    const list = targets();
    if (!list.length) return null;
    index = (index + 1) % list.length;
    const unit = list[index], seat = seatBehind(unit);
    state.pos = seat.pos;
    state.vel = [0, 0, 0];
    state.yaw = seat.yaw;
    state.pitch = seat.pitch;
    who.textContent = unit.team ? `${unit.team} · ${unit.name}` : unit.name;
    flash = 2.5;
    return unit;
  }

  function update(dt) {
    if (!active) return;
    if (input.pressed("interact")) next();
    flyStep(state, {
      forward: input.down("forward"), back: input.down("back"), left: input.down("left"), right: input.down("right"),
      up: input.down("jump"), down: input.down("crouch"), fast: input.down("sprint"),
    }, input.look, dt, box);
    place();
    if (flash > 0 && (flash -= dt) <= 0) who.textContent = "";
    if ((statusAt -= dt) <= 0) {
      statusAt = 0.25;
      line.textContent = status();
    }
  }

  return {
    start, stop, update, next,
    // Keep the camera inside `limits` ({ minX, maxX, minY, maxY, minZ, maxZ }: a 3v3 arena), or
    // give it the whole map back (null).
    confine(limits = null) { box = limits || whole; },
    get active() { return active; },
    get state() { return state; },
    dispose() { bar.remove(); },
  };
}
