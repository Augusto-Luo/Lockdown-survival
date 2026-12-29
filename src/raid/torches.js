// Torches in the world (a hunt, and the dark arena of 3v3 对抗): the player's own (L), and everybody else's as they carry them.
// Two real lights, in the scene from the start so that switching one on never compiles a material:
// one is the player's, the other goes to the nearest torch in somebody else's hand. The rest are
// seen by their beam. What shakes a torch is in torch-state.js.
import {
  AdditiveBlending, ConeGeometry, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, Quaternion, SphereGeometry, Vector3,
} from "../vendor/three-r180.js";
import { BOUNTY } from "../match/bounty-config.js";
import { createTorchState } from "./torch-state.js";

const COLOUR = 0xfff0d6, OWN_POWER = 60, OTHER_POWER = 34;
// Without a torch in a bunker without power (BOUNTY.blackout): what a hand's reach of the dark gives
// away. The player's own light again, turned into a dim round one that dies at arm's length.
const GLOW = { power: 0.4, angle: 1.35, penumbra: 1, decay: 1 };
const BEAMS = 5; // everybody else in a match of six
const REACH = 9; // metres a beam is seen along
const SEEN = 60; // metres: beyond this a torch is not drawn

export function createTorches(context) {
  const { events, render } = context;
  const own = createTorchState();
  const [mine, near] = render.torchLights;
  const root = new Group();
  root.name = "torches";
  context.scene.add(root);

  const cone = new ConeGeometry(1, 1, 20, 6, true).translate(0, -0.5, 0).rotateX(-Math.PI / 2); // from its tip along +z
  const at = cone.attributes.position, fade = [];
  for (let i = 0; i < at.count; i++) for (let c = 0; c < 3; c++) fade.push((1 - Math.min(1, at.getZ(i))) ** 1.6);
  cone.setAttribute("color", new Float32BufferAttribute(fade, 3));
  const ball = new SphereGeometry(0.05, 10, 8);
  const light = (options) => new MeshBasicMaterial({
    color: COLOUR, transparent: true, depthWrite: false, blending: AdditiveBlending, fog: false, toneMapped: false, side: DoubleSide, ...options,
  });
  const beams = Array.from({ length: BEAMS }, () => {
    const group = new Group(), shaft = new Mesh(cone, light({ vertexColors: true, opacity: 0.16 })), lens = new Mesh(ball, light({ opacity: 1 }));
    shaft.scale.set(REACH * 0.3, REACH * 0.3, REACH);
    group.add(shaft, lens);
    group.visible = false;
    root.add(group);
    return { group, shaft, lens };
  });

  const forward = new Vector3(), right = new Vector3(), up = new Vector3(), from = new Vector3(), dir = new Vector3(), axis = new Vector3(0, 0, 1), turn = new Quaternion();
  const thrown = { distance: mine.distance, angle: mine.angle, penumbra: mine.penumbra, decay: mine.decay };
  let live = false, clock = 0, night = 0;

  // Where a body's torch is and where it points: at the chest, along the aim.
  function carried(body) {
    const pitch = body.tpitch || 0, flat = Math.cos(pitch);
    dir.set(Math.sin(body.yaw) * flat, -Math.sin(pitch), Math.cos(body.yaw) * flat);
    from.copy(body.pos).addScaledVector(dir, 0.35);
    from.y += body.anim?.crouch > 0.5 ? 0.85 : 1.3;
  }

  const buzz = () => context.audio?.play?.("torch_buzz", { jitter: 0.1 });
  const shake = (kind, info) => { if (live && own.event(kind, info)) buzz(); };
  events.on("weapon:fire", () => shake("fire"));
  events.on("player:hit", () => shake("hurt"));
  events.on("player:jump", () => shake("jump"));
  events.on("player:land", ({ speed } = {}) => shake("land", { speed: Math.abs(speed || 0) }));
  events.on("hunt:roar", ({ pos }) => {
    const { roarNear, roarFar } = BOUNTY.boss, away = context.player.pos.distanceTo(from.set(pos.x, pos.y, pos.z));
    if (away < roarFar) shake("roar", { near: away <= roarNear ? 1 : 0 });
  });

  // The player's light goes where the camera ends up this frame, so it is set just before drawing.
  render.addPrePass(() => {
    const { state } = own;
    const lit = live && state.level > 0, glow = live && !lit && night > 0;
    mine.intensity = lit ? OWN_POWER * state.level : glow ? GLOW.power * night : 0;
    if (!mine.intensity) return;
    const { camera } = context;
    camera.getWorldDirection(forward);
    mine.distance = lit ? thrown.distance : BOUNTY.blackout.glow * 1.3; // its light is gone well before that
    mine.angle = lit ? thrown.angle : GLOW.angle;
    mine.penumbra = lit ? thrown.penumbra : GLOW.penumbra;
    mine.decay = lit ? thrown.decay : GLOW.decay;
    if (glow) { // from the chest, forward and a little down: a wall in front, the floor at the feet
      mine.position.copy(camera.position);
      mine.position.y -= 0.55;
      mine.target.position.copy(mine.position).add(forward);
      mine.target.position.y -= 0.5;
      mine.target.updateMatrixWorld();
      return;
    }
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    mine.position.copy(camera.position).addScaledVector(right, 0.2).addScaledVector(up, -0.2);
    mine.target.position.copy(camera.position).addScaledVector(forward, 12).addScaledVector(right, Math.tan(state.yaw) * 12).addScaledVector(up, Math.tan(state.pitch) * 12);
    mine.target.updateMatrixWorld();
  });

  function dark() {
    mine.intensity = near.intensity = 0;
    for (const beam of beams) beam.group.visible = false;
  }

  function reset() {
    live = false;
    night = 0;
    own.reset();
    context.player.torch = context.player.torchFlicker = false;
    dark();
  }

  return {
    own: own.state,
    begin(on) {
      reset();
      live = on;
    },
    reset,
    toggle() {
      if (!live) return;
      context.audio?.play?.(own.toggle() ? "torch_on" : "torch_off", { jitter: 0 });
    },
    // roster: everybody in the match. held: whether the player is on their feet or down (not dead).
    // dark: 0..1, how much of the light where the player stands is gone.
    update(dt, { roster, held = true, dark: gone = 0 } = {}) {
      if (!live) return;
      night = held ? gone : 0;
      clock += dt;
      const { player, camera } = context;
      if (!held && own.state.on) own.toggle(false);
      if (own.update(dt, { sprinting: held && player.sprinting })) buzz();
      player.torch = own.state.on;
      player.torchFlicker = own.state.disturbed;
      let count = 0, best = null, least = SEEN ** 2;
      for (const { body } of roster.hunters) {
        if (!body || body === player || !body.torch || !body.alive || body.absent || count >= BEAMS) continue;
        const away = body.pos.distanceToSquared(camera.position);
        if (away > SEEN ** 2) continue;
        carried(body);
        const level = body.flicker && Math.sin(clock * 71 + away) > 0 ? BOUNTY.torch.floor : 1;
        const beam = beams[count++];
        beam.group.visible = true;
        beam.group.position.copy(from);
        beam.group.quaternion.copy(turn.setFromUnitVectors(axis, dir));
        beam.shaft.material.opacity = 0.16 * level;
        beam.lens.scale.setScalar(0.6 + level);
        if (away >= least) continue;
        least = away;
        best = level;
        near.position.copy(from);
        near.target.position.copy(from).add(dir);
      }
      for (let i = count; i < BEAMS; i++) beams[i].group.visible = false;
      near.intensity = best === null ? 0 : OTHER_POWER * best;
      if (best !== null) near.target.updateMatrixWorld();
    },
    dispose() {
      dark();
      context.scene.remove(root);
      cone.dispose();
      ball.dispose();
    },
  };
}
