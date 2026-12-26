// What the bounty match puts into the world: the eight bunker gates and their terminals, the keys
// and perk chips our team knows about, our own way out, and a beacon over a bounty on the ground.
// Driven by the rules; owns no rules itself. The gates are the one thing here with a body: while
// they are shut each is a row of collision boxes that also stop bullets and sight.
import {
  AdditiveBlending, BoxGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, RingGeometry,
} from "../vendor/three-r180.js";

// Beams start above head height so they never fill the view of someone standing at their foot.
const BEAM_BASE = 3.2, BEAM_HEIGHT = 80;
const LIME = 0xb4ff33, RED = 0xff3b2f, AMBER = 0xffbc3d, BONE = 0xfff1c2, CYAN = 0x7fe8ff;
const GATE_THICKNESS = 0.2, GATE_SLICES = 4, GATE_SLIDE_SECONDS = 1.6;

const glow = (color, opacity) => new MeshBasicMaterial({
  color, transparent: true, opacity, depthWrite: false, blending: AdditiveBlending, fog: false, toneMapped: false, side: DoubleSide,
});

export function createBountyProps(scene) {
  const root = new Group();
  root.name = "bounty-props";
  scene.add(root);
  const beamGeometry = new CylinderGeometry(0.26, 0.2, BEAM_HEIGHT, 10, 1, true);
  const shortBeamGeometry = new CylinderGeometry(0.1, 0.1, 2.4, 8, 1, true);
  const coreGeometry = new BoxGeometry(0.34, 0.34, 0.34);
  const cardGeometry = new BoxGeometry(0.3, 0.19, 0.03);
  const chipGeometry = new BoxGeometry(0.22, 0.22, 0.05);
  const unitBox = new BoxGeometry(1, 1, 1);
  const shared = [beamGeometry, shortBeamGeometry, coreGeometry, cardGeometry, chipGeometry, unitBox];
  let owned = [], gates = [], pad = null, beacons = new Map(), tokens = new Map(), clock = 0, physics = null;

  const keep = (resource) => (owned.push(resource), resource);
  function beam(material) {
    const mesh = new Mesh(beamGeometry, material);
    mesh.position.y = BEAM_BASE + BEAM_HEIGHT / 2;
    mesh.frustumCulled = false;
    return mesh;
  }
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
    pad = null;
    beacons = new Map();
    tokens = new Map();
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
    const steel = keep(new MeshStandardMaterial({ color: 0x23262a, roughness: 0.62, metalness: 0.7 }));
    const band = keep(new MeshBasicMaterial({ color: AMBER, toneMapped: false }));
    const lamp = keep(new MeshBasicMaterial({ color: RED, toneMapped: false, fog: false }));
    const slab = block(steel, length, height, GATE_THICKNESS);
    slab.position.set(length / 2, height / 2, 0);
    leaf.add(slab);
    for (const y of [0.42, height - 0.42]) {
      const rib = block(steel, length, 0.12, GATE_THICKNESS + 0.08);
      rib.position.set(length / 2, y, 0);
      leaf.add(rib);
    }
    const stripe = block(band, length * 0.94, 0.09, GATE_THICKNESS + 0.03);
    stripe.position.set(length / 2, height * 0.5, 0);
    const light = block(lamp, length * 0.3, 0.07, GATE_THICKNESS + 0.05);
    light.position.set(length / 2, height - 0.2, 0);
    leaf.add(stripe, light);
    group.add(leaf);

    // The terminal: a post beside the frame on the side people arrive from.
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const normal = [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
    const outward = (site.pos.x - mid[0]) * normal[0] + (site.pos.z - mid[1]) * normal[1] >= 0 ? 1 : -1;
    const post = new Group();
    const end = stowAtB ? a : b; // the far jamb, so the post never sits in front of the stowed leaf
    post.position.set(end[0] + normal[0] * outward * 0.5, minY, end[1] + normal[1] * outward * 0.5);
    post.rotation.y = Math.atan2(normal[0] * outward, normal[1] * outward);
    const body = block(steel, 0.24, 1.2, 0.2);
    body.position.y = 0.6;
    const screen = block(lamp, 0.18, 0.13, 0.02);
    screen.position.set(0, 1.04, 0.11);
    post.add(body, screen);
    root.add(group);
    if (terminal) root.add(post); // 3v3 对抗 has no key to put in: the doors are walls there
    const gate = { id: site.id, door: site.door, leaf, lamp, band, boxes: [], slide: 0 };
    sealGate(gate);
    return gate;
  }

  // sites: the same object the rules were built from. team: whose way out to draw.
  // physics: where the shut gates put their collision; without it they are only pictures.
  // terminals: false leaves the key terminals out (a match in which the gates never open).
  function begin(sites, { team: ownTeam = null, physics: world = null, terminals = true } = {}) {
    reset();
    physics = world;
    gates = (sites.gates || []).filter((site) => site.door).map((site) => buildGate(site, terminals));
    const point = sites.extractions.find((spot) => spot.team === ownTeam);
    if (point) {
      const group = new Group();
      group.position.copy(point.pos);
      const radius = point.radius || 3.6;
      const ringMaterial = keep(glow(LIME, 0.5));
      const ring = new Mesh(keep(new RingGeometry(radius - 0.16, radius, 48)), ringMaterial);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.06;
      const inner = new Mesh(keep(new RingGeometry(radius * 0.42, radius * 0.42 + 0.06, 40)), ringMaterial);
      inner.rotation.x = -Math.PI / 2;
      inner.position.y = 0.06;
      // Out in the open: a sky beam our team can steer by from across the campus. Under a roof
      // (the way out on the hall floor in tests) a short column instead.
      const columnMaterial = keep(glow(LIME, 0.22));
      const indoors = point.pos.y < -2;
      const column = indoors ? new Mesh(shortBeamGeometry, columnMaterial) : beam(columnMaterial);
      if (indoors) {
        column.scale.set(2.2, 1.6, 2.2);
        column.position.y = 2.2;
      }
      group.add(ring, inner, column);
      root.add(group);
      pad = { group, inner, ringMaterial, columnMaterial, team: ownTeam };
    }
  }

  function beaconFor(bounty) {
    if (beacons.has(bounty.id)) return beacons.get(bounty.id);
    const group = new Group();
    const core = new Mesh(coreGeometry, keep(new MeshBasicMaterial({ color: BONE, fog: false, toneMapped: false })));
    core.position.y = 0.7;
    group.add(core, beam(keep(glow(BONE, 0.42))));
    root.add(group);
    const beacon = { group, core };
    beacons.set(bounty.id, beacon);
    return beacon;
  }

  // A key or a chip our team knows is lying there. No sky beam: the surface phase is silent.
  function tokenFor(item) {
    if (tokens.has(item.id)) return tokens.get(item.id);
    const colour = item.kind === "key" ? AMBER : CYAN;
    const group = new Group();
    const body = new Mesh(item.kind === "key" ? cardGeometry : chipGeometry, keep(new MeshBasicMaterial({ color: colour, fog: false, toneMapped: false })));
    body.position.y = 0.75;
    const column = new Mesh(shortBeamGeometry, keep(glow(colour, 0.4)));
    column.position.y = 1.3;
    group.add(body, column);
    root.add(group);
    const token = { group, body };
    tokens.set(item.id, token);
    return token;
  }

  // state: rules.state. view: rules.view(ownTeam), the only source for things that are secret.
  function update(dt, state, view) {
    clock += dt;
    const blink = 0.5 + 0.5 * Math.sin(clock * 9);
    const gateState = state.gate.state;
    for (const gate of gates) {
      if (gateState === "open") {
        if (gate.boxes.length) unsealGate(gate);
        gate.slide = Math.min(1, gate.slide + dt / GATE_SLIDE_SECONDS);
      }
      const eased = gate.slide * gate.slide * (3 - 2 * gate.slide);
      gate.leaf.scale.x = 1 - eased * 0.97;
      gate.leaf.visible = gate.slide < 1;
      gate.lamp.color.setHex(gateState === "open" ? LIME : gateState === "opening" && blink > 0.5 ? AMBER : RED);
      gate.band.color.setHex(gateState === "opening" && blink > 0.5 ? RED : AMBER);
    }
    if (pad) {
      const live = state.extracting.has(pad.team);
      pad.ringMaterial.opacity = live ? 0.55 + 0.4 * blink : 0.5;
      pad.columnMaterial.opacity = live ? 0.42 : 0.22;
      pad.inner.rotation.z = clock * 0.5;
    }
    for (const bounty of state.bounties) {
      const onGround = bounty.state === "ground";
      if (!onGround && !beacons.has(bounty.id)) continue;
      const beacon = beaconFor(bounty);
      beacon.group.visible = onGround;
      if (!onGround) continue;
      beacon.group.position.set(bounty.pos.x, bounty.pos.y, bounty.pos.z);
      beacon.core.rotation.y = clock * 1.6;
      beacon.core.position.y = 0.7 + Math.sin(clock * 2.4) * 0.08;
    }
    const known = new Set();
    for (const item of view?.items || []) {
      known.add(item.id);
      const token = tokenFor(item);
      token.group.visible = true;
      token.group.position.set(item.pos.x, item.pos.y, item.pos.z);
      token.body.rotation.y = clock * 2;
      token.body.position.y = 0.75 + Math.sin(clock * 2.4) * 0.06;
    }
    for (const [id, token] of tokens) if (!known.has(id)) token.group.visible = false;
  }

  return {
    root, begin, update, reset,
    get sealed() { return gates.some((gate) => gate.boxes.length > 0); },
    dispose() {
      reset();
      for (const geometry of shared) geometry.dispose();
      scene.remove(root);
    },
  };
}
