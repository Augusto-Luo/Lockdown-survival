// What a hunt puts into the world: the four bunker gates and their terminals, the injection posts
// outside them, the echo posts, the Boss's core on the ground, our own way out, and the waves of
// light that go out from a dying Mini-Boss, a post or the Boss. (A time core lies in the box of whoever
// dropped it: field-loot.js.) Nothing here is labelled and nothing reaches
// into the sky: a thing is found by walking up to it. Colour says whose it is, beats say which one.
// Driven by the rules (update) and by what is announced (hunt-signs.js calls wave, sweep, answer
// and draw); owns no rules itself. The gates are the one thing here with a body: while they are
// shut each is a row of collision boxes that also stop bullets and sight.
import {
  AdditiveBlending, BoxGeometry, CircleGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, RingGeometry, TorusGeometry,
} from "../vendor/three-r180.js";
import { BOUNTY, titleDef } from "../match/bounty-config.js";
import { ROPES } from "../world/ropes.js";
import { ECHO_MARK, createEchoBoxes } from "./echo-models.js";

const LIME = 0xb4ff33, RED = 0xff3b2f, AMBER = 0xffbc3d, BONE = 0xfff1c2, EMBER = 0xff2a18, UNLIT = 0x15130f;
const LAMPS = 4; // on every gate and terminal: they come on one by one as it opens
const POST_SHOWN = 90; // metres: a post further off than this is not drawn
const WAVES = 14; // waves of light in the air at once
const GATE_THICKNESS = 0.2, GATE_SLICES = 4, GATE_SLIDE_SECONDS = 1.6;

const glow = (color, opacity, shaded = false) => new MeshBasicMaterial({
  color, transparent: true, opacity, depthWrite: false, blending: AdditiveBlending, fog: false, toneMapped: false, side: DoubleSide, vertexColors: shaded,
});

// Additive light that fades out over a shape: its vertex colours go from 1 to 0 by `level(x, y, z)`.
function faded(geometry, level) {
  const at = geometry.attributes.position, colours = [];
  for (let i = 0; i < at.count; i++) {
    const value = Math.max(0, Math.min(1, level(at.getX(i), at.getY(i), at.getZ(i))));
    colours.push(value, value, value);
  }
  geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
  return geometry;
}

/** How bright a thing with `beats` beats is at `time`: that many short swells, then a rest. 0..1 */
export function beatLight(time, beats, period = 2.4) {
  const t = ((time % period) + period) % period;
  let level = 0;
  for (let beat = 0; beat < beats; beat++) {
    const since = t - beat * 0.34;
    if (since >= 0) level = Math.max(level, Math.min(1, since / 0.04) * Math.exp(-since / 0.16));
  }
  return level;
}

export function createBountyProps(scene) {
  const root = new Group();
  root.name = "bounty-props";
  scene.add(root);
  const unitBox = new BoxGeometry(1, 1, 1);
  const coreGeometry = new BoxGeometry(0.34, 0.34, 0.34);
  const hoopGeometry = new TorusGeometry(0.3, 0.018, 6, 28);
  // light on the ground under a thing, brightest in the middle
  const poolGeometry = faded(new CircleGeometry(1, 28), (x, y) => (1 - Math.hypot(x, y)) ** 2);
  // a wall of light standing on a circle, gone at its top; and a slice of light, gone at its rim
  const wallGeometry = faded(new CylinderGeometry(1, 1, 1, 56, 6, true).translate(0, 0.5, 0), (x, y) => (1 - y) ** 2);
  const slice = (Math.PI * 2) / BOUNTY.echo.sectors;
  const sliceGeometry = faded(new RingGeometry(0.06, 1, 14, 8, -slice / 2, slice), (x, y) => 1 - Math.hypot(x, y));
  // and the edge that stands on the slice's middle line: lying flat it cannot be read from the side
  const edgeGeometry = faded(new PlaneGeometry(1, 0.24, 14, 4).translate(0.5, 0.12, 0).rotateX(Math.PI / 2), (x, y, z) => (1 - x) * (1 - z / 0.24) ** 1.5);
  const shared = [unitBox, coreGeometry, hoopGeometry, poolGeometry, wallGeometry, sliceGeometry, edgeGeometry];
  // One of each lamp colour for everything that has lamps: a lamp changes by changing its material.
  const lampOf = Object.fromEntries([["off", 0x1b1310], ["red", RED], ["amber", AMBER], ["lime", LIME]]
    .map(([name, color]) => [name, new MeshBasicMaterial({ color, toneMapped: false, fog: false })]));
  const pale = new MeshBasicMaterial({ color: BONE, toneMapped: false, fog: false });
  const steel = new MeshStandardMaterial({ color: 0x23262a, roughness: 0.62, metalness: 0.7 });
  let owned = [], gates = [], pad = null, cores = new Map(), clock = 0, physics = null;
  let injectors = [], echoes = [], embers = [], waves = [], drawn = null, slotLights = [];
  const marks = new Map(); // "gate:UG01" -> where the hand goes on it (src/raid/reach.js)

  const keep = (resource) => (owned.push(resource), resource);
  const block = (material, width, height, depth) => {
    const mesh = new Mesh(unitBox, material);
    mesh.scale.set(width, height, depth);
    return mesh;
  };

  function sealGate(gate) {
    if (!physics?.addBox || gate.boxes.length) return;
    const { a, b, minY, maxY } = gate.door;
    for (let slice = 0; slice < GATE_SLICES; slice++) {
      const t0 = slice / GATE_SLICES, t1 = (slice + 1) / GATE_SLICES;
      const x0 = a[0] + (b[0] - a[0]) * t0, x1 = a[0] + (b[0] - a[0]) * t1;
      const z0 = a[1] + (b[1] - a[1]) * t0, z1 = a[1] + (b[1] - a[1]) * t1;
      const half = GATE_THICKNESS / 2;
      gate.boxes.push(physics.addBox(
        [Math.min(x0, x1) - half, minY - 0.4, Math.min(z0, z1) - half],
        [Math.max(x0, x1) + half, maxY + 0.3, Math.max(z0, z1) + half],
        { ballistic: true, surface: "metal", gate: gate.id },
      ));
    }
  }

  function unsealGate(gate) {
    for (const box of gate.boxes) physics.removeBox(box);
    gate.boxes = [];
  }

  function reset() {
    for (const gate of gates) unsealGate(gate);
    for (const child of [...root.children]) root.remove(child);
    for (const resource of owned) resource.dispose();
    owned = [];
    gates = [];
    pad = drawn = null;
    cores = new Map();
    marks.clear();
    injectors = [];
    echoes = [];
    embers = [];
    waves = [];
    slotLights = [];
  }

  // `count` lamps in a row, `width` metres long in all.
  function lampRow(parent, width, height, y, z) {
    const lamps = [];
    for (let i = 0; i < LAMPS; i++) {
      const lamp = block(lampOf.red, (width / LAMPS) * 0.8, height, 0.03);
      lamp.position.set(((i + 0.5) / LAMPS - 0.5) * width, y, z);
      parent.add(lamp);
      lamps.push(lamp);
    }
    return lamps;
  }

  // A sliding leaf across the door frame, hinged at the stowed end so opening pulls it into the jamb.
  function buildGate(site, terminal = true) {
    const { a, b, minY, maxY } = site.door;
    const stowAtB = site.door.stow === "b";
    const from = stowAtB ? b : a, to = stowAtB ? a : b;
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]), height = maxY - minY;
    const group = new Group();
    group.position.set(from[0], minY, from[1]);
    group.rotation.y = Math.atan2(-(to[1] - from[1]), to[0] - from[0]);
    const leaf = new Group();
    const slab = block(steel, length, height, GATE_THICKNESS);
    slab.position.set(length / 2, height / 2, 0);
    leaf.add(slab);
    for (const y of [0.42, height - 0.42]) {
      const rib = block(steel, length, 0.12, GATE_THICKNESS + 0.08);
      rib.position.set(length / 2, y, 0);
      leaf.add(rib);
    }
    // a row of lamps on either face, over a stripe
    const stripe = block(lampOf.amber, length * 0.94, 0.05, GATE_THICKNESS + 0.03);
    stripe.position.set(length / 2, height * 0.5, 0);
    leaf.add(stripe);
    const rows = new Group();
    rows.position.x = length / 2;
    leaf.add(rows);
    const lamps = [1, -1].map((face) => lampRow(rows, length * 0.62, 0.09, height - 0.2, face * (GATE_THICKNESS / 2 + 0.02)));
    group.add(leaf);

    // The terminal: a post on the side people arrive from, clear of the frame's column, its lamps
    // under an edge of the same pale light that marks everything else that can be worked.
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const normal = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
    const outward = (site.pos.x - mid[0]) * normal[0] + (site.pos.z - mid[1]) * normal[1] >= 0 ? 1 : -1;
    const post = new Group();
    const end = stowAtB ? a : b; // the far jamb, so the post never sits in front of the stowed leaf
    const inward = 0.55 / (length / 2);
    post.position.set(end[0] + (mid[0] - end[0]) * inward + normal[0] * outward * 0.6, minY, end[1] + (mid[1] - end[1]) * inward + normal[1] * outward * 0.6);
    post.rotation.y = Math.atan2(normal[0] * outward, normal[1] * outward);
    const body = block(steel, 0.3, 1.24, 0.2), edge = block(pale, 0.34, 0.03, 0.24);
    body.position.y = 0.62;
    edge.position.y = 1.255;
    post.add(body, edge);
    const row = lampRow(post, 0.25, 0.17, 1.08, 0.11);
    // Under them a slot for every time core it wants before it does anything, lit like the ones on the
    // injection posts; until they all are, the lamps and the edge stay dark.
    const wants = BOUNTY.gate.needs;
    const slots = Array.from({ length: terminal ? wants : 0 }, (_, index) => {
      const slot = block(slotLight(index), 0.16, 0.13, 0.03);
      slot.position.set(0, 0.86 - (wants - 1 - index) * 0.2, 0.1);
      post.add(slot);
      return slot;
    });
    lamps.push(row);
    root.add(group);
    if (terminal) { // 3v3 对抗 has nothing to work here: the doors are walls there
      root.add(post);
      const face = [normal[0] * outward, normal[1] * outward];
      marks.set(`gate:${site.id}`, { mark: { x: post.position.x + face[0] * 0.14, y: minY + 1.08, z: post.position.z + face[1] * 0.14 }, out: face });
    }
    const gate = { id: site.id, door: site.door, leaf, stripe, lamps, row, edge, slots, boxes: [], slide: 0 };
    sealGate(gate);
    return gate;
  }

  // The light of the `index`-th core that went in, wherever it shows: one material for all of them.
  function slotLight(index) {
    return slotLights[index] ||= keep(new MeshBasicMaterial({ color: UNLIT, toneMapped: false, fog: false }));
  }

  // Outside a bunker entrance: a waist-high post with a socket on top and one slot for every time
  // core there is. A slot fills with the light of the core that went in, on all the posts at once.
  function buildInjector(site) {
    const group = new Group();
    group.position.set(site.pos.x, site.pos.y, site.pos.z);
    const base = block(steel, 0.52, 0.1, 0.52), body = block(steel, 0.3, 1.16, 0.3), head = block(steel, 0.4, 0.08, 0.4);
    base.position.y = 0.05;
    body.position.y = 0.66;
    head.position.y = 1.28;
    const band = keep(new MeshBasicMaterial({ color: BONE, toneMapped: false, fog: false }));
    const hoop = new Mesh(hoopGeometry, band);
    hoop.rotation.x = Math.PI / 2;
    hoop.scale.setScalar(0.62);
    hoop.position.y = 1.36;
    group.add(base, body, head, hoop);
    for (let index = 0; index < BOUNTY.elites.titles.length; index++) {
      const material = slotLight(index);
      for (const face of [0, 1, 2, 3]) {
        const slot = block(material, 0.16, 0.13, 0.03), turn = new Group();
        slot.position.set(0, 0.42 + index * 0.24, 0.155);
        turn.rotation.y = (face * Math.PI) / 2;
        turn.add(slot);
        group.add(turn);
      }
    }
    const pool = new Mesh(poolGeometry, keep(glow(BONE, 0, true)));
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.05;
    pool.scale.setScalar(2.2);
    group.add(pool);
    root.add(group);
    marks.set(`inject:${site.id}`, { mark: { x: site.pos.x, y: site.pos.y + 1.36, z: site.pos.z }, out: null });
    return { id: site.id, group, band, pool, flash: 0, colour: BONE };
  }

  // An echo post is a box on a wall (echo-models.js); what it answers is laid on the floor before it.
  function buildEcho(site) {
    const group = new Group(), at = site.at || [site.pos.x, site.pos.y + 1.45, site.pos.z], out = site.out || [0, 1];
    group.position.set(site.pos.x, site.pos.y, site.pos.z);
    root.add(group);
    marks.set(`echo:${site.id}`, { mark: { x: at[0] + out[0] * ECHO_MARK, y: at[1] - 0.045, z: at[2] + out[1] * ECHO_MARK }, out });
    return { id: site.id, group, at, out, coat: site.coat };
  }

  // sites: the same object the rules were built from. team: whose way out to draw.
  // physics: where the shut gates put their collision; without it they are only pictures.
  // terminals: false leaves the terminals out (a match in which the gates never open).
  function begin(sites, { team: ownTeam = null, physics: world = null, terminals = true } = {}) {
    reset();
    physics = world;
    gates = (sites.gates || []).filter((site) => site.door).map((site) => buildGate(site, terminals));
    injectors = (sites.injectors || []).map(buildInjector);
    echoes = (sites.echoes || []).map(buildEcho);
    if (echoes.length) {
      const boxes = createEchoBoxes(echoes);
      keep(boxes.geometry);
      root.add(boxes);
    }
    const point = (sites.extractions || []).find((spot) => spot.team === ownTeam);
    if (point) {
      const group = new Group(), radius = point.radius || BOUNTY.extraction.radius;
      group.position.copy(point.pos);
      const material = keep(glow(LIME, 0.5));
      const ring = new Mesh(keep(new RingGeometry(radius - 0.16, radius, 48)), material);
      const inner = new Mesh(keep(new RingGeometry(radius * 0.42, radius * 0.42 + 0.06, 40)), material);
      for (const mesh of [ring, inner]) {
        mesh.rotation.x = -Math.PI / 2;
        mesh.position.y = 0.06;
      }
      const wall = new Mesh(wallGeometry, keep(glow(LIME, 0.2, true)));
      wall.scale.set(radius, 0.5, radius);
      group.add(ring, inner, wall);
      group.visible = false;
      root.add(group);
      pad = { group, inner, wall, material, team: ownTeam, pos: point.pos };
    }
    if (!terminals) return;
    // The ropes keep a red lamp of their own: the way out of the hall once its power is gone.
    for (const rope of ROPES) {
      const group = new Group();
      group.position.set(rope.rope[0], rope.foot[1], rope.rope[1]);
      const lamp = new Mesh(unitBox, keep(new MeshBasicMaterial({ color: EMBER, toneMapped: false, fog: false })));
      lamp.scale.set(0.12, 0.3, 0.12);
      lamp.position.y = 2.5;
      const pool = new Mesh(poolGeometry, keep(glow(EMBER, 0.5, true)));
      pool.rotation.x = -Math.PI / 2;
      pool.position.y = 0.05;
      pool.scale.setScalar(2.6);
      group.add(lamp, pool);
      group.visible = false;
      root.add(group);
      embers.push({ group, pool });
    }
    // Waves are made up front: one that goes off in a fight costs nothing.
    for (let i = 0; i < WAVES; i++) {
      const mesh = new Mesh(wallGeometry, keep(glow(BONE, 0, true)));
      mesh.visible = false;
      root.add(mesh);
      waves.push({ mesh, t: 0, seconds: 0, from: 0, to: 0, height: 0, strength: 0 });
    }
    for (const post of [...injectors, ...echoes]) {
      const fan = new Mesh(sliceGeometry, keep(glow(BONE, 0, true)));
      fan.position.y = 0.09;
      fan.visible = false;
      fan.rotation.order = "YXZ";
      fan.rotation.x = -Math.PI / 2;
      fan.add(new Mesh(edgeGeometry, fan.material));
      post.group.add(fan);
      post.fan = { mesh: fan, t: Infinity, seconds: 0, bearing: 0, beats: [] };
      if (post.at) { // it hangs on a wall, and what it means may lie behind that
        fan.material.depthTest = false;
        fan.renderOrder = 4;
      }
    }
  }

  // ---------------------------------------------------------------- what is announced

  // A wave of light over the ground from `pos`, `from` metres out to `to` (or in, the other way
  // round) in `seconds`, `after` seconds from now.
  function wave(pos, colour, { from = 0.6, to = 14, seconds = 1.1, height = 2.4, strength = 0.7, after = 0 } = {}) {
    const free = waves.find((entry) => entry.t >= entry.seconds) || waves.reduce((old, entry) => (!old || entry.t / entry.seconds > old.t / old.seconds ? entry : old), null);
    if (!free) return;
    Object.assign(free, { t: -after, seconds, from, to, height, strength });
    free.mesh.position.set(pos.x, pos.y + 0.03, pos.z);
    free.mesh.material.color.setHex(colour);
    free.mesh.visible = false;
  }

  // A post shows which way: its slice of light lies towards `bearing` (atan2(dx, dz)), stays `seconds`
  // and swells at every one of `beats` (seconds from now). An injection post's swings round to it.
  function sweep(id, bearing, { colour = BONE, seconds = 4, beats = [] } = {}) {
    const post = [...injectors, ...echoes].find((entry) => entry.id === id);
    if (!post?.fan) return;
    Object.assign(post.fan, { t: 0, seconds, bearing, beats });
    post.fan.mesh.material.color.setHex(colour);
  }

  // A post has taken a time core.
  function answer(id, colour) {
    const post = injectors.find((entry) => entry.id === id);
    if (post) Object.assign(post, { flash: 1, colour });
  }

  // The Boss draws its light in for `seconds`.
  function draw(pos, seconds) {
    drawn = { pos: { x: pos.x, y: pos.y, z: pos.z }, left: seconds, seconds, next: 0 };
  }

  // ---------------------------------------------------------------- frame

  function tokenFor(map, id, geometry, colour) {
    if (map.has(id)) return map.get(id);
    const group = new Group(), material = keep(new MeshBasicMaterial({ color: colour, fog: false, toneMapped: false }));
    const body = new Mesh(geometry, material);
    const pool = new Mesh(poolGeometry, keep(glow(colour, 0.5, true)));
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.05;
    pool.scale.setScalar(1.3);
    group.add(body, pool);
    root.add(group);
    const token = { group, body, pool, material, colour };
    map.set(id, token);
    return token;
  }

  function updateLights(dt) {
    for (const entry of waves) {
      if (entry.t >= entry.seconds) continue;
      entry.t += dt;
      const k = entry.t / entry.seconds;
      entry.mesh.visible = k >= 0 && k < 1;
      if (!entry.mesh.visible) continue;
      const out = 1 - (1 - k) ** 2, radius = Math.max(0.05, entry.from + (entry.to - entry.from) * (entry.to > entry.from ? out : k * k));
      entry.mesh.scale.set(radius, entry.height, radius);
      entry.mesh.material.opacity = entry.strength * (entry.to > entry.from ? (1 - k) ** 1.5 : Math.min(1, k * 4));
    }
    for (const { fan, at: still } of [...injectors, ...echoes]) {
      if (!fan || fan.t >= fan.seconds) continue;
      fan.t += dt;
      const { mesh, t } = fan;
      mesh.visible = t < fan.seconds;
      const turned = still ? 1 : 1 - (1 - Math.min(1, t / 0.7)) ** 3;
      mesh.rotation.y = fan.bearing - Math.PI / 2 + (1 - turned) * Math.PI * 1.5;
      mesh.scale.setScalar(1.2 + 4.8 * turned);
      const beat = fan.beats.reduce((level, at) => (t >= at ? Math.max(level, Math.exp(-(t - at) / 0.2)) : level), 0);
      mesh.material.opacity = (0.28 + 0.72 * beat) * Math.min(1, t / 0.15, (fan.seconds - t) / 0.6);
    }
    if (!drawn) return;
    drawn.left -= dt;
    if ((drawn.next -= dt) <= 0) {
      const k = 1 - drawn.left / drawn.seconds;
      drawn.next = 0.55 - 0.42 * k;
      wave(drawn.pos, EMBER, { from: 11 - 4 * k, to: 0.3, seconds: 0.7 - 0.3 * k, height: 1.6 + 1.6 * k, strength: 0.35 + 0.65 * k });
    }
    if (drawn.left <= 0) drawn = null;
  }

  // state: rules.state. view: rules.view(ownTeam), the only source for things that are secret.
  // eye: where the player looks from. held: the colour of the time core in the player's hands.
  function update(dt, state, view, { eye = null, held = null } = {}) {
    clock += dt;
    const blink = 0.5 + 0.5 * Math.sin(clock * 9);
    const away = (pos) => (eye ? Math.hypot(eye.x - pos.x, eye.z - pos.z) + Math.abs(eye.y - pos.y) : 0);
    const gateState = state.gate.state, total = BOUNTY.gate.openSeconds, dead = gateState === "sealed" && state.injected < BOUNTY.gate.needs;
    const lit = gateState === "opening" ? Math.min(LAMPS, 1 + Math.floor((1 - state.gate.left / total) * LAMPS)) : 0;
    for (const gate of gates) {
      if (gateState === "open") {
        if (gate.boxes.length) unsealGate(gate);
        gate.slide = Math.min(1, gate.slide + dt / GATE_SLIDE_SECONDS);
      }
      const eased = gate.slide * gate.slide * (3 - 2 * gate.slide);
      gate.leaf.scale.x = 1 - eased * 0.97;
      gate.leaf.visible = gate.slide < 1;
      for (const row of gate.lamps) {
        row.forEach((lamp, index) => {
          lamp.material = gateState === "open" ? lampOf.lime : gateState !== "opening" ? lampOf.red
            : index < lit - 1 || (index === lit - 1 && blink > 0.4) ? lampOf.amber : lampOf.off;
        });
      }
      if (dead) for (const lamp of gate.row) lamp.material = lampOf.off;
      gate.edge.material = dead ? lampOf.off : pale;
      gate.stripe.material = gateState === "opening" && blink > 0.5 ? lampOf.red : lampOf.amber;
    }

    const spent = (state.cores || []).filter((core) => core.state === "used");
    slotLights.forEach((light, index) => light.color.setHex(spent[index] ? titleDef(spent[index].title)?.colour ?? BONE : UNLIT));
    for (const post of injectors) {
      const distance = away(post.group.position);
      post.group.visible = distance < POST_SHOWN;
      if (!post.group.visible) continue;
      post.flash = Math.max(0, post.flash - dt / 2.2);
      // It answers a core brought near it, before a hand is laid on it.
      const near = held != null && distance < 14 ? 1 - distance / 18 : 0;
      const breath = near ? near * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(clock * (3 + 5 * near)))) : 0;
      const level = Math.max(post.flash, breath);
      post.band.color.setHex(post.flash > breath ? post.colour : near ? held : BONE).multiplyScalar(0.16 + 1.3 * level);
      post.pool.material.color.setHex(post.flash > breath ? post.colour : held ?? BONE);
      post.pool.material.opacity = 0.7 * level;
      post.pool.scale.setScalar(2.2 + 3 * post.flash);
    }

    if (pad) {
      // Only for a squad that has earned it, and only from close by.
      const show = view?.extraction ? Math.max(0, Math.min(1, (BOUNTY.beacon.ring - away(pad.pos)) / 2)) : 0;
      pad.group.visible = show > 0;
      const live = state.extracting.has(pad.team);
      pad.material.opacity = show * (live ? 0.55 + 0.4 * blink : 0.5);
      pad.wall.material.opacity = show * (live ? 0.5 : 0.2);
      pad.wall.scale.y = live ? 1.1 + 0.3 * blink : 0.5;
      pad.inner.rotation.z = clock * 0.5;
    }
    for (const bounty of state.bounties) {
      const onGround = bounty.state === "ground";
      if (!onGround && !cores.has(bounty.id)) continue;
      const token = tokenFor(cores, bounty.id, coreGeometry, BONE);
      token.group.visible = onGround;
      if (!onGround) continue;
      token.group.position.set(bounty.pos.x, bounty.pos.y, bounty.pos.z);
      token.body.rotation.y = clock * 1.6;
      token.body.position.y = 0.7 + Math.sin(clock * 2.4) * 0.08;
    }
    for (const { group, pool } of embers) {
      group.visible = Boolean(state.blackout);
      pool.material.opacity = 0.42 + 0.1 * Math.sin(clock * 2.1 + group.position.x);
    }
    updateLights(dt);
  }

  return {
    root, begin, update, reset, wave, sweep, answer, draw, marks,
    get sealed() { return gates.some((gate) => gate.boxes.length > 0); },
    dispose() {
      reset();
      for (const resource of [...shared, ...Object.values(lampOf), pale, steel]) resource.dispose();
      scene.remove(root);
    },
  };
}
