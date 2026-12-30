// Thrown grenades: a flashbang and a frag. One flight model for both (an arc, one bounce, then it
// lies where it stops until the fuse runs out) and two ways to go off. The flight and the blind
// time are plain functions so they can be tested without a scene.
import { Group, Mesh, MeshBasicMaterial, CylinderGeometry, SphereGeometry, Vector3 } from "../vendor/three-r180.js";
import { BOUNTY } from "../match/bounty-config.js";
import { operatorMaterial } from "../enemies/operator-mesh.js";
import { grenadeGeometry } from "./grenade-model.js";
import { blastShare, daze, dazeFrom } from "../combat/blast.js";
import { canHit } from "../combat/combatants.js";

const SKIN = 0.06;
const step = new Vector3(), direction = new Vector3(), probe = new Vector3(), aim = new Vector3();

// Launch velocity. `dir` (a look direction) throws at full strength; `target` throws just hard
// enough to land near it, which is what a bot wants.
export function launchVelocity({ from, dir = null, target = null }, tune = BOUNTY.throwables, out = new Vector3()) {
  if (dir) return out.copy(dir).normalize().multiplyScalar(tune.speed).setY(out.y + tune.lob * tune.speed);
  out.subVectors(target, from);
  const reach = Math.hypot(out.x, out.z), rise = out.y;
  const speed = Math.min(tune.speed, Math.sqrt(Math.max(1, reach) * tune.gravity) * 0.92);
  out.setY(0).normalize().multiplyScalar(speed * 0.82);
  out.y = speed * 0.58 + Math.max(0, rise) * 0.6;
  return out;
}

// Advances one grenade: { pos, vel, bounces, resting }. raycast(origin, direction, max) -> { dist, normal } | null.
// Returns "bounce" on the frame it hits something for the first time, "rest" when it settles.
export function stepThrowable(body, dt, raycast, tune = BOUNTY.throwables) {
  if (body.resting) return null;
  body.vel.y -= tune.gravity * dt;
  step.copy(body.vel).multiplyScalar(dt);
  const length = step.length();
  if (length < 1e-6) return null;
  direction.copy(step).multiplyScalar(1 / length);
  const hit = raycast(body.pos, direction, length + SKIN);
  if (!hit) {
    body.pos.add(step);
    return null;
  }
  body.pos.addScaledVector(direction, Math.max(0, hit.dist - SKIN));
  if (body.bounces >= 1) {
    body.vel.set(0, 0, 0);
    body.resting = true;
    return "rest";
  }
  body.bounces++;
  // reflect, and lose most of the speed
  body.vel.addScaledVector(hit.normal, -2 * body.vel.dot(hit.normal)).multiplyScalar(tune.bounce);
  return "bounce";
}

// How long a flash blinds someone: full at the grenade, least at the edge, halved facing away.
// facing: dot of their look direction with the direction to the flash.
export function flashSeconds({ distance, facing = 1, sight = true }, flash = BOUNTY.throwables.flashbang) {
  if (!sight || distance > flash.radius) return 0;
  const seconds = flash.blindMax + (flash.blindMin - flash.blindMax) * (distance / flash.radius);
  return facing < 0.15 ? seconds * flash.facingAway : seconds;
}

export function createThrowables(context) {
  const tune = BOUNTY.throwables;
  const root = new Group();
  root.name = "throwables";
  context.scene.add(root);
  const flareGeometry = new SphereGeometry(1, 14, 10);
  // Nearly twice life size, so that they can be followed: the ball then rests on what it lies on (SKIN).
  // Both stand upright, so that the spin, round X, turns them head over heels.
  const looks = {
    flashbang: [new CylinderGeometry(0.045, 0.045, 0.14, 10), new MeshBasicMaterial({ color: 0xcfd6c4 })],
    frag: [grenadeGeometry("frag", { lever: false }).rotateZ(Math.PI / 2).scale(1.9, 1.9, 1.9), operatorMaterial("rigid")],
  };
  const live = [], flares = [];
  let serial = 0;
  const forward = new Vector3();
  let blind = 0, blindTotal = 0;

  const raycast = (origin, dir, max) => context.physics.raycast(origin, dir, max);
  const clearTo = (from, to) => context.physics.lineOfSight(from, to);

  // kind: "flashbang" | "frag". by: a roster id ("player" for the player), kept for attribution.
  // Give `dir` (a look direction) or `target` (a point to land near).
  function toss({ kind, from, dir = null, target = null, by = null }) {
    if (!tune[kind] || !from || (!dir && !target)) return false;
    const mesh = new Mesh(...looks[kind]);
    mesh.position.copy(from);
    root.add(mesh);
    const vel = launchVelocity({ from, dir, target }, tune);
    // Roughly where it comes down (flat ground a body's height below the hand, walls ignored):
    // what a bot runs from while the grenade is still in the air (src/enemies/hunter-bots.js).
    const aim = target ? target.clone() : from.clone().addScaledVector(vel, (vel.y + Math.sqrt(vel.y ** 2 + 2 * tune.gravity * 1.5)) / tune.gravity).setY(from.y - 1.5);
    live.push({
      id: ++serial, kind, by, mesh, fuse: tune[kind].fuse, aim,
      pos: from.clone(), vel, bounces: 0, resting: false, spin: 9,
    });
    context.events.emit("throwable:thrown", { kind, by, from, aim });
    return true;
  }

  function flare(pos, colour, size, seconds) {
    const material = new MeshBasicMaterial({ color: colour, transparent: true, opacity: 0.9, depthWrite: false, fog: false, toneMapped: false });
    const mesh = new Mesh(flareGeometry, material);
    mesh.position.copy(pos);
    root.add(mesh);
    flares.push({ mesh, material, size, t: 0, seconds });
  }

  const clock = () => context.time?.t ?? 0;

  function dazePlayer(grenade, distance) {
    const dose = dazeFrom(tune[grenade.kind], distance);
    if (daze(context.player, clock(), dose)) context.events.emit("player:dazed", { ...dose, kind: grenade.kind, by: grenade.by });
  }

  function burstFlash(grenade) {
    const origin = probe.copy(grenade.pos).setY(grenade.pos.y + 0.25).clone();
    flare(origin, 0xffffff, 3.2, 0.22);
    const now = clock();
    const [least, most] = tune.flashbang.botBlind;
    // The garrison knows its own flashbangs are coming and looks away.
    const roster = context.raid?.roster, own = roster?.get(grenade.by);
    const garrison = own?.kind === "garrison";
    for (const enemy of context.enemies?.list || []) {
      if (!enemy.alive) continue;
      if (garrison && roster.get(enemy.hunt?.id)?.kind === "garrison") continue;
      const head = aim.copy(enemy.pos).setY(enemy.pos.y + (enemy.hover || 0) + 1.5);
      const distance = head.distanceTo(origin);
      if (distance > tune.flashbang.radius || !clearTo(origin, head)) continue;
      const seconds = most + (least - most) * (distance / tune.flashbang.radius);
      enemy.blindUntil = Math.max(enemy.blindUntil || 0, now + seconds);
      daze(enemy, now, dazeFrom(tune.flashbang, distance));
      if (enemy.hang) context.enemies.rouse?.(enemy, own?.body || context.player);
    }
    const player = context.player;
    if (!player?.alive || !context.camera) return; // the headless arena has no player's eyes
    const eye = context.camera.position;
    const distance = eye.distanceTo(origin);
    context.camera.getWorldDirection(forward);
    const facing = distance > 0.01 ? forward.dot(aim.subVectors(origin, eye).normalize()) : 1;
    const sight = distance <= tune.flashbang.radius && clearTo(origin, eye);
    const seconds = flashSeconds({ distance, facing, sight }, tune.flashbang);
    if (sight) dazePlayer(grenade, distance); // the ears have no back to turn
    if (seconds > blind) {
      blind = blindTotal = seconds;
      context.events.emit("player:flashed", { seconds, by: grenade.by });
    }
  }

  function burstFrag(grenade) {
    const origin = probe.copy(grenade.pos).setY(grenade.pos.y + 0.3).clone();
    const { radius, damage, falloff } = tune.frag;
    const thrower = grenade.by === "player" ? "player" : context.raid?.roster?.get(grenade.by)?.body || grenade.by;
    context.fx?.explosion?.(origin, 1.4);
    flare(origin, 0xffc27a, 3, 0.2);
    context.combat?.explode(origin, radius, damage, thrower, falloff);
    // Whoever it could hurt is dazed too. On every page, for every body: whose page it is only decides
    // who takes the damage.
    const now = clock();
    for (const enemy of context.enemies?.list || []) {
      if (!enemy.alive || !canHit(enemy.hunt?.match, grenade.by, enemy.hunt?.id)) continue;
      const lift = enemy.hover || 0, distance = aim.copy(enemy.pos).setY(enemy.pos.y + lift).distanceTo(origin);
      if (distance < radius && clearTo(origin, aim.setY(aim.y + 0.5))) daze(enemy, now, dazeFrom(tune.frag, distance));
    }
    // explode() never hurts the side that threw it; whoever threw it is still standing next to it.
    const player = context.player;
    const own = grenade.by === "player";
    if (!player?.alive || !own && !canHit(context.raid?.rules ? context.raid : undefined, grenade.by, "player")) return;
    const chest = aim.copy(player.pos).setY(player.pos.y + 1);
    const distance = chest.distanceTo(origin);
    if (distance >= radius || !clearTo(origin, chest)) return;
    if (own) player.damage(damage * blastShare(distance, radius, falloff), origin);
    if (player.alive) dazePlayer(grenade, distance);
  }

  function update(dt) {
    blind = Math.max(0, blind - dt);
    for (let index = live.length - 1; index >= 0; index--) {
      const grenade = live[index];
      const event = stepThrowable(grenade, dt, raycast, tune);
      if (event) context.events.emit("throwable:bounce", { kind: grenade.kind, pos: grenade.pos, rest: event === "rest" });
      grenade.mesh.position.copy(grenade.pos);
      if (!grenade.resting) grenade.mesh.rotation.x += grenade.spin * dt;
      grenade.fuse -= dt;
      if (grenade.fuse > 0) continue;
      live.splice(index, 1);
      root.remove(grenade.mesh);
      context.events.emit("throwable:burst", { kind: grenade.kind, pos: grenade.pos.clone(), by: grenade.by });
      grenade.kind === "frag" ? burstFrag(grenade) : burstFlash(grenade);
    }
    for (let index = flares.length - 1; index >= 0; index--) {
      const entry = flares[index];
      entry.t += dt;
      const k = entry.t / entry.seconds;
      if (k >= 1) {
        root.remove(entry.mesh);
        entry.material.dispose();
        flares.splice(index, 1);
        continue;
      }
      entry.mesh.scale.setScalar(entry.size * (0.3 + 0.7 * k));
      entry.material.opacity = 0.9 * (1 - k);
    }
  }

  function reset() {
    for (const grenade of live) root.remove(grenade.mesh);
    for (const entry of flares) {
      root.remove(entry.mesh);
      entry.material.dispose();
    }
    live.length = flares.length = 0;
    blind = blindTotal = 0;
    if (context.player) context.player.daze = null;
  }

  return {
    toss, update, reset,
    get live() { return live.length; },
    // the grenades in the air or on the ground right now: { id, kind, by, pos, aim, resting, fuse }
    get grenades() { return live; },
    // 0..1: how white the player's screen should be right now (full, then a fade over the last second and a half).
    get blind() { return blind <= 0 ? 0 : Math.min(1, blind / Math.min(1.5, blindTotal)); },
    get blindSeconds() { return blind; },
  };
}
