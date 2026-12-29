// How a squad leaves by its beacon. The ring it stood in goes up as a ring of strong light, closes on
// the beacon and draws in whoever is there, on their feet or down; they are carried up inside it, and
// at the top of it they are gone. BOUNTY.extraction.lift has the numbers.
//
// liftAt is where somebody is on the way: one function for the bodies (src/enemies/drone.js) and for
// the player's own eyes (src/raid/raid.js), so everybody sees everybody go the same way. createAscents
// is the light, made up front: nothing is built or compiled at the moment it is needed.
import { AdditiveBlending, BufferGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial } from "../vendor/three-r180.js";

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mixed = (a, b, k) => a + (b - a) * k;
const HOVER = 1.3; // metres up by the time the light has them in the middle
const CLOSE = 0.85; // metres from the beacon they are drawn to
const GONE = 0.3; // seconds at the end of it in which a body thins out into the light
export const AFTERGLOW = 0.7; // seconds the light takes to close once they are gone

/**
 * `t` seconds into it. from: where they stood; centre: the beacon. Writes x, y, z into `out` and
 * returns how much of them is left to see (1, then to 0 at the very end).
 */
export function liftAt(t, { from, centre, seconds, pull, rise }, out) {
  const dx = from.x - centre.x, dz = from.z - centre.z, start = Math.hypot(dx, dz), k = clamp01(t / seconds);
  const drawn = clamp01(t / pull) ** 2.4; // slowly, then all at once
  const radius = mixed(start, Math.min(start, CLOSE), drawn), angle = Math.atan2(dz, dx) + 2.6 * k * k;
  const climb = clamp01((t - pull * 0.7) / (seconds - pull * 0.7));
  out.x = centre.x + Math.cos(angle) * radius;
  out.z = centre.z + Math.sin(angle) * radius;
  out.y = from.y + HOVER * smooth(0.1, pull, t) + (rise - HOVER) * climb ** 2.3;
  return 1 - smooth(seconds - GONE, seconds, t);
}

/** Somebody who goes along from somewhere else goes up where they are. */
export const liftCentre = (pos, beacon, radius) => (Math.hypot(pos.x - beacon.x, pos.z - beacon.z) <= radius + 1.5 ? beacon : pos);

// Thin upright strips of light about the axis: [angle, radius, bottom, top, half width], brightest at
// the bottom (or the middle, for the ones that fly).
function strips(list, { flying = false } = {}) {
  const position = [], color = [], index = [];
  for (const [angle, radius, bottom, top, half] of list) {
    const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius, rows = flying ? [[bottom, 0], [mixed(bottom, top, 0.7), 1], [top, 0]] : [[bottom, 1], [mixed(bottom, top, 0.35), 0.5], [top, 0]];
    for (const turn of [angle, angle + Math.PI / 2]) {
      const base = position.length / 3, ox = Math.cos(turn) * half, oz = Math.sin(turn) * half;
      for (const [y, level] of rows) {
        position.push(x - ox, y, z - oz, x + ox, y, z + oz);
        color.push(level, level, level, level, level, level);
      }
      for (let row = 0; row < rows.length - 1; row++) {
        const a = base + row * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(color, 3));
  geometry.setIndex(index);
  return geometry;
}

const BEAMS = 16, SPARKS = 54, HEIGHT = 70;
// Seen from down the street and further it is that many times as strong and its middle that many times
// as tall, or the haze and the roofs would swallow it and it would look like the beam before it
// (sky-beam.js) had only gone out. Close by it is as it is.
const AFAR = { from: 15, to: 70, gain: 7, tall: 5 };

/**
 * wall, column, pool: unit shapes of light that fade out (src/raid/bounty-props.js has them already).
 * count: how many can go on at once.
 */
export function createAscents(stage, { wall, column, pool }, count = 4) {
  const beams = strips(Array.from({ length: BEAMS }, (_, i) => [(i / BEAMS) * Math.PI * 2, 1, 0, 1, i % 2 ? 0.016 : 0.032]));
  const sparks = strips(Array.from({ length: SPARKS }, (_, i) => {
    const y = ((i * 0.618) % 1), long = 0.02 + 0.045 * ((i * 0.377) % 1);
    return [i * 2.39996, 0.2 + 0.8 * Math.sqrt((i + 0.5) / SPARKS), y, y + long, 0.008];
  }), { flying: true });
  const owned = [beams, sparks];
  const light = (color) => {
    const material = new MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending, fog: false, toneMapped: false, side: DoubleSide, vertexColors: true });
    owned.push(material);
    return material;
  };
  const all = Array.from({ length: count }, () => {
    const group = new Group(), coloured = light(0xffffff), white = light(0xffffff), thin = light(0xffffff);
    const parts = {
      beams: new Mesh(beams, coloured), sheet: new Mesh(wall, thin), core: new Mesh(column, white),
      sparks: new Mesh(sparks, white), floor: new Mesh(pool, coloured),
    };
    for (const mesh of Object.values(parts)) {
      mesh.frustumCulled = false; // far taller than anything its bounds are worked out for
      group.add(mesh);
    }
    parts.floor.rotation.x = -Math.PI / 2;
    parts.floor.position.y = 0.06;
    group.visible = false;
    stage.add(group);
    return { group, parts, coloured, white, thin, t: Infinity, seconds: 1, pull: 1, radius: 1 };
  });

  /** From `pos` up. radius: of the ring it starts as. */
  function start(pos, colour, { radius, seconds, pull }) {
    const entry = all.find((other) => !other.group.visible) || all.reduce((old, other) => (other.t > old.t ? other : old));
    Object.assign(entry, { t: 0, radius, seconds, pull, colour });
    entry.group.position.set(pos.x, pos.y, pos.z);
    entry.group.visible = true;
  }

  function update(dt, eye = null) {
    for (const entry of all) {
      if (!entry.group.visible) continue;
      const { parts, group, seconds, pull, radius } = entry, t = (entry.t += dt);
      if (t > seconds + AFTERGLOW) {
        group.visible = false;
        continue;
      }
      const out = smooth(seconds, seconds + AFTERGLOW, t), up = 1 - Math.exp(-t * 7), shut = clamp01(t / pull) ** 2;
      const ring = Math.max(0.02, mixed(radius, Math.min(radius, 1.9), shut) * (1 - out)), high = HEIGHT * up;
      const flare = Math.exp(-(((t - seconds) / 0.16) ** 2)); // the moment they are gone
      // From inside it is walls of light going round, not a white screen.
      const away = eye ? Math.hypot(eye.x - group.position.x, eye.z - group.position.z) : 10, inside = smooth(2.2, 6, away);
      const afar = smooth(AFAR.from, AFAR.to, away), gain = mixed(1, AFAR.gain, afar);
      for (const material of [entry.coloured, entry.thin]) material.color.setHex(entry.colour).multiplyScalar(gain);
      entry.white.color.setScalar(gain);
      parts.beams.scale.set(ring, high, ring);
      parts.beams.rotation.y = 0.5 * t + 1.5 * t * t;
      parts.sheet.scale.set(ring * 1.02, high * 0.5, ring * 1.02);
      const width = mixed(0.15, 1.5, smooth(0.2, pull, t)) * (1 - out) * (1 + 0.5 * flare);
      parts.core.scale.set(Math.max(0.02, width), high * 1.3 * mixed(1, AFAR.tall, afar), Math.max(0.02, width));
      parts.sparks.scale.set(ring * 1.1, HEIGHT * 0.6, ring * 1.1);
      parts.sparks.position.y = -HEIGHT * 0.6 + 9 * t + 13 * t * t; // out of the ground, faster and faster
      parts.sparks.rotation.y = -0.8 * t;
      parts.floor.scale.setScalar(Math.max(0.02, ring * 1.6));
      entry.coloured.opacity = Math.min(1, up * 1.2) * (1 - out);
      entry.thin.opacity = (0.55 * Math.exp(-t * 1.6) + 0.3 + 0.5 * flare) * (1 - out) * (0.3 + 0.7 * inside);
      // (thin while they climb, so that they can be seen in it; blinding as they go)
      entry.white.opacity = (0.5 * Math.exp(-t * 2.2) + 0.2 + 0.8 * flare) * (1 - out) * (0.18 + 0.82 * inside);
    }
  }

  return {
    start, update,
    get running() { return all.filter((entry) => entry.group.visible).length; },
    reset() { for (const entry of all) entry.group.visible = false; },
    dispose() { for (const resource of owned) resource.dispose(); },
  };
}
