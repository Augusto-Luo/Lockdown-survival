// What a hunt puts into the world: the four bunker gates and their terminals, the echo posts
// (echo-posts.js), the beacon each squad leaves by, the Boss's core on the ground, and the waves of
// light that go out from a dying Mini-Boss, a post or the Boss. (A time core lies in the box of whoever
// dropped it: field-loot.js.) Nothing here is labelled, and nothing but a running beacon reaches into
// the sky: a thing is found by walking up to it. Colour says whose it is, beats say which one.
// Driven by the rules (update) and by what is announced (hunt-signs.js calls wave, show, answer,
// draw and ascend); owns no rules itself. The gates are the one thing here with a body: while they are
// shut each is a row of collision boxes that also stop bullets and sight.
import {
  AdditiveBlending, BoxGeometry, CircleGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, RingGeometry, TorusGeometry,
} from "../vendor/three-r180.js";
import { BOUNTY, titleDef } from "../match/bounty-config.js";
import { ROPES } from "../world/ropes.js";
import { createEchoPosts } from "./echo-posts.js";
import { createAscents } from "../effects/ascent.js";
import { createSkyBeam } from "../effects/sky-beam.js";

const LIME = 0xb4ff33, RED = 0xff3b2f, AMBER = 0xffbc3d, BONE = 0xfff1c2, EMBER = 0xff2a18, UNLIT = 0x15130f;
const LAMPS = 4; // on every gate and terminal: they come on one by one as it opens
const DEVICE_SHOWN = 110; // metres: a beacon that is not running is not drawn from further off than this
const ARC = 96; // steps of the arc that says how much longer a beacon runs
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
  const stage = new Group(); // what belongs to one match
  root.add(stage);
  const posts = createEchoPosts(root);
  const unitBox = new BoxGeometry(1, 1, 1);
  const coreGeometry = new BoxGeometry(0.34, 0.34, 0.34);
  const hoopGeometry = new TorusGeometry(0.3, 0.018, 6, 28);
  // light on the ground under a thing, brightest in the middle
  const poolGeometry = faded(new CircleGeometry(1, 28), (x, y) => (1 - Math.hypot(x, y)) ** 2);
  // a wall of light standing on a circle, gone at its top; and a column of it, gone far up
  const wallGeometry = faded(new CylinderGeometry(1, 1, 1, 56, 6, true).translate(0, 0.5, 0), (x, y) => (1 - y) ** 2);
  const columnGeometry = faded(new CylinderGeometry(0.75, 1, 1, 20, 10, true).translate(0, 0.5, 0), (x, y) => (1 - y) ** 1.4);
  const drumGeometry = new CylinderGeometry(0.5, 0.56, 1, 10);
  const ascents = createAscents(root, { wall: wallGeometry, column: columnGeometry, pool: poolGeometry });
  const beams = [createSkyBeam(root), createSkyBeam(root)]; // over a running beacon, one for each squad's
  const shared = [unitBox, coreGeometry, hoopGeometry, poolGeometry, wallGeometry, columnGeometry, drumGeometry];
  // One of each lamp colour for everything that has lamps: a lamp changes by changing its material.
  const lampOf = Object.fromEntries([["off", 0x1b1310], ["red", RED], ["amber", AMBER], ["lime", LIME]]
    .map(([name, color]) => [name, new MeshBasicMaterial({ color, toneMapped: false, fog: false })]));
  const pale = new MeshBasicMaterial({ color: BONE, toneMapped: false, fog: false });
  const steel = new MeshStandardMaterial({ color: 0x23262a, roughness: 0.62, metalness: 0.7 });
  let owned = [], gates = [], beacons = [], cores = new Map(), clock = 0, physics = null, ours = null;
  let embers = [], waves = [], drawn = null, slotLights = [];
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
    stage.clear();
    posts.reset();
    ascents.reset();
    for (const beam of beams) beam.hide();
    for (const resource of owned) resource.dispose();
    owned = [];
    gates = [];
    beacons = [];
    drawn = null;
    cores = new Map();
    marks.clear();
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
    // Under them a slot for every time core it wants before it does anything, lit by the ones that have
    // been found; until they all are, the lamps and the edge stay dark.
    const wants = BOUNTY.gate.needs;
    const slots = Array.from({ length: terminal ? wants : 0 }, (_, index) => {
      const slot = block(slotLight(index), 0.16, 0.13, 0.03);
      slot.position.set(0, 0.86 - (wants - 1 - index) * 0.2, 0.1);
      post.add(slot);
      return slot;
    });
    lamps.push(row);
    stage.add(group);
    if (terminal) { // 3v3 对抗 has nothing to work here: the doors are walls there
      stage.add(post);
      const face = [normal[0] * outward, normal[1] * outward];
      marks.set(`gate:${site.id}`, { mark: { x: post.position.x + face[0] * 0.14, y: minY + 1.08, z: post.position.z + face[1] * 0.14 }, out: face });
    }
    const gate = { id: site.id, door: site.door, leaf, stripe, lamps, row, edge, slots, boxes: [], slide: 0 };
    sealGate(gate);
    return gate;
  }

  // The light of the `index`-th core that was found: one material for all the terminals.
  function slotLight(index) {
    return slotLights[index] ||= keep(new MeshBasicMaterial({ color: UNLIT, toneMapped: false, fog: false }));
  }

  // A squad's way out: a knee-high drum with a mast on it and a hoop for a lamp, dark until its own
  // squad knows of it. Once started it draws the circle to stand in, with an arc in it that runs out,
  // and a thin beam into the sky the whole map can see (sky-beam.js).
  function buildBeacon(point, own, beam) {
    const group = new Group(), radius = point.radius || BOUNTY.extraction.radius, colour = own ? LIME : RED;
    group.position.copy(point.pos);
    const drum = new Mesh(drumGeometry, steel), mast = block(steel, 0.12, 1, 0.12), head = block(steel, 0.34, 0.1, 0.34);
    drum.scale.set(0.8, 0.34, 0.8);
    drum.position.y = 0.17;
    mast.position.y = 0.8;
    head.position.y = 1.3;
    for (let foot = 0; foot < 3; foot++) {
      const leg = block(steel, 0.1, 0.08, 0.62), turn = new Group();
      leg.position.set(0, 0.05, 0.6);
      turn.rotation.y = (foot * Math.PI * 2) / 3;
      turn.add(leg);
      group.add(turn);
    }
    const lamp = keep(new MeshBasicMaterial({ color: UNLIT, toneMapped: false, fog: false }));
    const hoop = new Mesh(hoopGeometry, lamp), stripe = block(lamp, 0.13, 0.5, 0.13);
    hoop.rotation.x = Math.PI / 2;
    hoop.scale.setScalar(0.72);
    hoop.position.y = 1.4;
    stripe.position.y = 0.86;
    group.add(drum, mast, head, hoop, stripe);
    const field = new Group(), line = keep(glow(colour, 0.8)), rest = keep(glow(colour, 0.9));
    const ring = new Mesh(keep(new RingGeometry(radius - 0.14, radius, 72)), line);
    const arc = new Mesh(keep(new RingGeometry(radius - 0.75, radius - 0.35, ARC, 1, Math.PI / 2, Math.PI * 2)), rest);
    for (const mesh of [ring, arc]) {
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = 0.07;
    }
    const wall = new Mesh(wallGeometry, keep(glow(colour, 0.4, true)));
    wall.scale.set(radius, 1.5, radius);
    field.add(ring, arc, wall);
    field.visible = false;
    group.add(field);
    stage.add(group);
    marks.set(`beacon:${point.id}`, { mark: { x: point.pos.x, y: point.pos.y + 1.4, z: point.pos.z }, out: null });
    return { id: point.id, team: point.team, own, group, field, lamp, line, rest, arc, wall, beam, colour, top: { x: point.pos.x, y: point.pos.y + 1.4, z: point.pos.z } };
  }

  function paint(beacon, colour) {
    if (beacon.colour === colour) return;
    beacon.colour = colour;
    for (const material of [beacon.line, beacon.rest, beacon.wall.material]) material.color.setHex(colour);
  }

  // sites: the same object the rules were built from. team: ours, whose beacon is lime.
  // physics: where the shut gates put their collision; without it they are only pictures.
  // roomSun: the daylight in the map's rooms, for the paint of the echo posts.
  // terminals: false leaves the terminals out (a match in which the gates never open).
  function begin(sites, { team: ownTeam = null, physics: world = null, roomSun = null, terminals = true } = {}) {
    reset();
    ours = ownTeam;
    physics = world;
    gates = (sites.gates || []).filter((site) => site.door).map((site) => buildGate(site, terminals));
    posts.begin(sites.echoes || [], { physics, roomSun });
    for (const [id, entry] of posts.marks) marks.set(`echo:${id}`, entry);
    beacons = (sites.extractions || []).map((point, index) => buildBeacon(point, point.team === ownTeam, (beams[index] ||= createSkyBeam(root))));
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
      stage.add(group);
      embers.push({ group, pool });
    }
    // Waves are made up front: one that goes off in a fight costs nothing.
    for (let i = 0; i < WAVES; i++) {
      const mesh = new Mesh(wallGeometry, keep(glow(BONE, 0, true)));
      mesh.visible = false;
      stage.add(mesh);
      waves.push({ mesh, t: 0, seconds: 0, from: 0, to: 0, height: 0, strength: 0 });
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

  // The Boss draws its light in for `seconds`.
  function draw(pos, seconds) {
    drawn = { pos: { x: pos.x, y: pos.y, z: pos.z }, left: seconds, seconds, next: 0 };
  }

  // The light a squad leaves in, over a ring of `radius` metres.
  function ascend(pos, colour, radius = BOUNTY.extraction.radius) {
    ascents.start(pos, colour, { radius, ...BOUNTY.extraction.lift });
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
    stage.add(group);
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
  // eye: where the player looks from.
  function update(dt, state, view, { eye = null } = {}) {
    clock += dt;
    const blink = 0.5 + 0.5 * Math.sin(clock * 9);
    const away = (pos) => (eye ? Math.hypot(eye.x - pos.x, eye.z - pos.z) + Math.abs(eye.y - pos.y) : 0);
    const gateState = state.gate.state, total = BOUNTY.gate.openSeconds, found = (state.cores || []).filter((core) => core.got);
    const dead = gateState === "sealed" && (state.found ?? 0) < BOUNTY.gate.needs;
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

    slotLights.forEach((light, index) => light.color.setHex(found[index] ? titleDef(found[index].title)?.colour ?? BONE : UNLIT));
    posts.update(dt, { eye, time: state.time ?? clock });

    ascents.update(dt, eye);
    for (const beacon of beacons) {
      // Whoever started it, whosever it is: its light is the colour of the squad that leaves by it.
      const [team, live] = [...(state.beacons || [])].find(([, entry]) => entry.point === beacon.id) || [];
      const { group, field, lamp } = beacon;
      if (live) paint(beacon, team === ours ? LIME : RED);
      group.visible = Boolean(live) || away(group.position) < DEVICE_SHOWN;
      field.visible = Boolean(live);
      const last = live?.left < 10, period = last ? 0.6 : 1.25; // quicker as it runs out
      beacon.beam.update(dt, { at: beacon.top, colour: beacon.colour, running: Boolean(live), age: live ? live.seconds - live.left : 0, period, away: away(group.position) });
      if (!live) {
        // Its own squad's, once it knows of it: a slow blink. Anybody else's stays dark.
        const known = beacon.own && view?.extraction?.id === beacon.id;
        lamp.color.setHex(known ? LIME : UNLIT);
        if (known) lamp.color.multiplyScalar(0.12 + 0.9 * beatLight(clock, 1, 2.2));
        continue;
      }
      const beat = beatLight(live.seconds - live.left, 1, period);
      lamp.color.setHex(beacon.colour).multiplyScalar(0.7 + 0.9 * beat);
      beacon.line.opacity = 0.55 + 0.45 * beat;
      beacon.rest.opacity = last ? 0.5 + 0.5 * beat : 0.85;
      beacon.arc.geometry.setDrawRange(0, 6 * Math.max(0, Math.ceil(ARC * (live.left / live.seconds))));
      beacon.wall.material.opacity = 0.26 + 0.3 * beat;
      beacon.wall.scale.y = 1.3 + 0.5 * beat;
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
    root, begin, update, reset, wave, draw, ascend, marks,
    // An echo post puts up what it has to show, or has taken a time core (echo-posts.js).
    show: (id, target) => posts.show(id, target),
    answer: (id, colour) => posts.answer(id, colour),
    get sealed() { return gates.some((gate) => gate.boxes.length > 0); },
    dispose() {
      reset();
      posts.dispose();
      ascents.dispose();
      for (const beam of beams) beam.dispose();
      for (const resource of [...shared, ...Object.values(lampOf), pale, steel]) resource.dispose();
      scene.remove(root);
    },
  };
}
