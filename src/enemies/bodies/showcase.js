// Character sheet for the procedural bodies: ?show=enemies&eshow=bodies
//
//   set=operators | bots | robots | all | warden:alpha,boss,...   which bodies, left to right
//   pose=stand | aim | walk | run | crouch | reload | melee | dead | downed | crawl | revive | mix
//   view=front | 34 | side | back | 34b | <degrees>   how far every body is turned
//   spin=1        slow turntable        team=<id or rrggbb>   colour for bodies given without one
//   dark=1        no extra studio light (the renderer's own dusk light only)
//   flat=1        strong ambient fill, to inspect shaded sides
//
//   strip=<action>&from=0&to=1.2   a film strip: one body, left to right, at evenly spaced moments of
//                 one action (see SCENARIOS); weapon=<id> puts a gun in its hands
//
// The same controls are live on window.__bodies: pose(name), view(name or
// degrees), spin(on), shot(distance, height, side), strip(action, options), play(action) and list.
import { AmbientLight, DirectionalLight, Vector3 } from "../../vendor/three-r180.js";
import { createRobotThreats } from "./robot-threats.js";
import { ENEMY_DIFFICULTY } from "../difficulty.js";
import { createOperator, resetHumanMotion, updateHumanShell } from "../human-shells.js";
import { OPERATOR_STYLES } from "../operator-mesh.js";

const SETS = {
  operators: ["warden:alpha", "ghost:alpha", "quartermaster:alpha", "warden:bravo", "ghost:bravo", "quartermaster:bravo"],
  bots: ["vanguard:alpha", "sentinel:alpha", "vulture:alpha", "vanguard:bravo", "sentinel:bravo", "vulture:bravo"],
  robots: ["scav", "raider", "heavy", "guard", "elite", "boss"],
};
SETS.all = [...SETS.operators, ...SETS.bots, ...SETS.robots];
const VIEWS = { front: 0, 34: 35, side: 90, back: 180, "34b": 145 };
const POSES = ["stand", "aim", "walk", "run", "crouch", "reload", "melee", "dead", "downed", "crawl", "revive"];
const SPACING = 1.25;

// Each action as it reaches the body in a match, second by second: drive(enemy, t, dt, human).
const walk = (enemy, speed, dt, side = 0) => {
  enemy.pos.z += speed * dt;
  enemy.pos.x += side * dt;
};
const between = (t, from, to) => t >= from && t < to;
const shoot = (human, enemy, t, dt, times) => {
  for (const at of times) if (t >= at && t - dt < at) human.recoil = 1;
};
export const SCENARIOS = {
  aim: { length: 2, drive(e, t, dt, h) { e.mode = between(t, 0.3, 1.5) ? "engage" : "patrol"; shoot(h, e, t, dt, [0.75, 0.95, 1.15]); } },
  fire: { length: 1.2, drive(e, t, dt, h) { e.mode = "engage"; shoot(h, e, t, dt, [0.2, 0.32, 0.44]); } },
  single: { length: 1.4, drive(e, t, dt, h) { e.mode = "engage"; shoot(h, e, t, dt, [0.15]); } },
  walk: { length: 1.2, drive(e, t, dt) { walk(e, 1.5, dt); } },
  jog: { length: 0.9, drive(e, t, dt) { walk(e, 3.2, dt); e.anim.sprint = true; } }, // what squad bots do most
  run: { length: 0.8, drive(e, t, dt) { walk(e, 5.5, dt); e.anim.sprint = true; } },
  strafe: { length: 1.2, drive(e, t, dt) { e.mode = "engage"; walk(e, 0, dt, 1.8); } },
  stop: { length: 1.5, drive(e, t, dt) { const on = t < 0.4; walk(e, on ? 5.5 : 0, dt); e.anim.sprint = on; } },
  start: { length: 1, drive(e, t, dt) { const on = t > 0.2; walk(e, on ? 5.5 : 0, dt); e.anim.sprint = on; } },
  turn: { length: 1.2, drive(e, t, dt) { if (between(t, 0.2, 0.6)) e.yaw += dt * 6; } },
  crouch: { length: 2.2, drive(e, t) { e.anim.crouch = between(t, 0.2, 1.3) ? 1 : 0; } },
  sneak: { length: 1.2, drive(e, t, dt) { e.anim.crouch = 1; walk(e, 1.2, dt); } },
  cover: { length: 3, drive(e, t, dt, h) {
    const out = between(t, 1, 2.2);
    e.anim.cover = !out; e.anim.crouch = out ? 0 : 1; e.anim.peek = out ? 1 : 0; e.mode = "engage";
    shoot(h, e, t, dt, [1.6, 1.8]);
  } },
  reload: { length: 2, drive(e, t) { e.mode = "engage"; e.anim.reload = between(t, 0.1, 1.75) ? (t - 0.1) / 1.65 : 0; } },
  melee: { length: 1.3, drive(e, t, dt) {
    e.mode = "engage";
    e.es = between(t, 0.1, 0.34) ? "wind" : between(t, 0.34, 0.6) ? "lunge" : between(t, 0.6, 1.15) ? "recover" : null;
    e.anim.melee = e.es === "wind" ? (t - 0.1) / 0.24 : e.es === "lunge" ? 1 : e.es === "recover" ? (1.15 - t) / 0.55 : 0;
    if (e.es === "lunge") walk(e, 6, dt);
  } },
  throw: { length: 1.2, drive(e, t, dt) { if (t >= 0.1 && t - dt < 0.1) e.throwT = 1; else e.throwT = Math.max(0, (e.throwT || 0) - dt * 2.2); } },
  hit: { length: 1.2, drive(e, t, dt) { e.mode = "engage"; if (t >= 0.1 && t - dt < 0.1) { e.hp -= 30; e.anim.stagger = 1; } e.anim.stagger = Math.max(0, (e.anim.stagger || 0) - dt * 3); } },
  daze: { length: 3, drive(e, t) { e.shaken = Math.min(1, Math.max(0, 3 - t) / 1.8); } },
  jump: { length: 1.4, drive(e, t) { const u = t - 0.15; e.anim.air = between(u, 0, 0.62); e.pos.y = e.anim.air ? Math.max(0, 4.6 * u - 7.4 * u * u) : 0; } },
  drop: { length: 1.5, drive(e, t) { const u = Math.max(0, t - 0.15), high = 4.5; e.pos.y = Math.max(0, high - 10.5 * u * u); e.anim.air = u > 0 && e.pos.y > 0; } },
  swap: { length: 1, drive(e, t, dt, h) { if (t >= 0.1 && t - dt < 0.1) h.setWeapon(h.weaponId === "bully" ? "m77" : "bully"); } },
  revive: { length: 2.4, drive(e, t) { e.anim.interact = between(t, 0.2, 1.8) ? 1 : 0; } },
  operate: { length: 2.4, drive(e, t) { e.anim.interact = between(t, 0.2, 1.8) ? 2 : 0; } },
  down: { length: 1.4, drive(e, t) { e.downed = t > 0.1; } },
  rise: { length: 1.6, warm(e) { e.downed = true; }, drive(e, t) { e.downed = t < 0.1; } },
};

function parseTeam(value) {
  if (value == null || value === "") return null;
  return /^[0-9a-f]{6}$/i.test(value) ? parseInt(value, 16) : value;
}

export function showcaseBodies(context) {
  const params = context.params;
  const names = (SETS[params.set] || (params.set ? params.set.split(",") : SETS.all));
  const fallbackTeam = parseTeam(params.team);
  if (!params.dark) {
    const key = new DirectionalLight(0xfff4e6, 2.6);
    key.position.set(3, 6, 5);
    const rim = new DirectionalLight(0xbcd4ff, 1.4);
    rim.position.set(-4, 3, -5);
    context.scene.add(key, rim, new AmbientLight(0xffffff, params.flat ? 2.6 : 0.9));
  }

  const spacing = ["downed", "crawl", "revive", "dead"].includes(params.pose) ? 2.6 : SPACING;
  const perRow = names.length > 9 ? 6 : names.length;
  const actors = names.map((name, index) => {
    const [style, teamName] = name.split(":");
    const garrison = OPERATOR_STYLES[style]?.family === "robot";
    const team = garrison ? null : parseTeam(teamName) ?? fallbackTeam;
    const human = createOperator({ id: `show-${index}`, style, team }, index);
    const column = index % perRow, row = Math.floor(index / perRow);
    human.group.position.set((column - (perRow - 1) / 2) * spacing, 0, -row * 2.4);
    human.group.scale.setScalar(ENEMY_DIFFICULTY[style]?.scale || 1);
    const weapon = ENEMY_DIFFICULTY[style]?.weapon;
    if (weapon) human.setWeapon(weapon);
    context.scene.add(human.group);
    return {
      human, index, pose: "stand", time: index * 0.37,
      enemy: {
        alive: true, mode: "patrol", flare: 0, hp: 100, pos: new Vector3(), yaw: 0,
        tyaw: 0, tpitch: 0, hyaw: 0, hpitch: 0, anim: {}, look: { style, team }, dieRoll: 0,
      },
    };
  });

  const threats = createRobotThreats(context.scene, actors.length);
  const state = { yaw: 0, spin: !!params.spin, time: 0, held: false, play: null };
  function setPose(name) {
    actors.forEach((actor, index) => {
      const pose = name === "mix" ? POSES[index % POSES.length] : POSES.includes(name) ? name : "stand";
      actor.pose = pose;
      actor.time = 0;
      state.held = false;
      state.play = null;
      const e = actor.enemy;
      Object.assign(e, { alive: pose !== "dead", mode: pose === "aim" || pose === "crouch" ? "engage" : "patrol", es: null, flare: 0 });
      e.anim = { crouch: pose === "crouch" ? 1 : 0 };
      e.dieRoll = ((index * 0.37) % 1) * (index % 2 ? -1 : 1);
      e.pos.set(0, 0, 0);
    });
  }
  // One actor per moment. Every body plays the whole action from a settled start up to its own
  // moment and is held there, so a single picture shows the action's timing and spacing.
  async function strip(action, { from = 0, to = SCENARIOS[action].length, weapon = null } = {}) {
    state.held = true;
    if (weapon) {
      for (const { human } of actors) human.setWeapon(weapon);
      await Promise.all(actors.map(({ human }) => human.weaponReady)); // some guns are loaded
    }
    const scenario = SCENARIOS[action];
    actors.forEach((actor, index) => {
      const { human, enemy } = actor;
      const moment = from + (to - from) * index / Math.max(1, actors.length - 1);
      Object.assign(enemy, { alive: true, downed: false, mode: "patrol", es: null, hp: 100, throwT: 0, yaw: 0, tyaw: 0, tpitch: 0, anim: {} });
      enemy.pos.set(0, 0, 0);
      const run = (seconds, drive) => {
        for (let t = 0; t < seconds; t += 1 / 60) {
          drive(enemy, t, 1 / 60, human);
          updateHumanShell(human, 1 / 60, enemy);
        }
      };
      resetHumanMotion(human, enemy);
      human.phase = human.clock = 0;
      run(1.5, (e) => { e.mode = /^(fire|single|strafe|cover|reload|melee|hit|daze)$/.test(action) ? "engage" : "patrol"; scenario.warm?.(e); });
      if (/^(walk|jog|run|strafe|sneak)$/.test(action)) run(1.5, scenario.drive);
      run(moment + 1 / 120, scenario.drive);
      human.group.position.y = /^(jump|drop)$/.test(action) ? enemy.pos.y : 0;
      human.group.rotation.y = state.yaw + enemy.yaw;
    });
  }
  // The same action over and over on every body, at `speed`.
  function play(action, { speed = 1, weapon = null } = {}) {
    state.held = false;
    state.play = { action, t: 0, speed };
    for (const { human, enemy } of actors) {
      Object.assign(enemy, { alive: true, downed: false, es: null, anim: {} });
      if (weapon) human.setWeapon(weapon);
    }
  }
  function setView(view) {
    const degrees = VIEWS[view] ?? (Number(view) || 0);
    state.yaw = (degrees * Math.PI) / 180;
  }
  setPose(params.pose || "stand");
  setView(params.view || "front");

  function update(dt) {
    threats.clear();
    state.time += dt;
    if (state.spin) state.yaw += dt * 0.7;
    if (state.held) return;
    if (state.play) {
      const { play } = state, scenario = SCENARIOS[play.action], step = dt * play.speed;
      if ((play.t += step) > scenario.length + 0.4) play.t = 0;
      for (const { human, enemy } of actors) {
        scenario.drive(enemy, play.t, step, human);
        human.group.rotation.y = state.yaw;
        human.group.position.y = /^(jump|drop)$/.test(play.action) ? enemy.pos.y : 0;
        updateHumanShell(human, step, enemy);
      }
      return;
    }
    for (const actor of actors) {
      const { human, enemy, pose } = actor;
      actor.time += dt;
      human.group.rotation.y = state.yaw;
      // Motion is fed as position deltas while the body stays put: a treadmill.
      if (pose === "walk") enemy.pos.z += 1.5 * dt;
      else if (pose === "run") enemy.pos.z += 5.5 * dt;
      else if (pose === "crawl") enemy.pos.z += dt;
      enemy.downed = pose === "downed" || pose === "crawl" || (pose === "revive" && actor.time % 4 < 1.8);
      if (pose === "aim") {
        enemy.tyaw = Math.sin(actor.time * 0.6) * 0.35;
        enemy.tpitch = Math.sin(actor.time * 0.45) * 0.15;
        const fire = Math.sin(actor.time * 9) > 0.96;
        if (fire && !enemy.flare) human.recoil = 1;
        enemy.flare = fire ? 1 : 0;
      } else enemy.tyaw = enemy.tpitch = 0;
      if (pose === "reload") enemy.anim.reload = ((actor.time * 0.45) % 1.2) / 1.2 < 0.84 ? (((actor.time * 0.45) % 1.2) / 1.2) / 0.84 : 0;
      if (pose === "melee") enemy.es = actor.time % 1.6 < 0.5 ? "wind" : actor.time % 1.6 < 0.9 ? "lunge" : null;
      updateHumanShell(human, dt, enemy);
      if (enemy.alive) threats.add(human, context.camera);
    }
  }

  const width = perRow * spacing;
  const distance = Math.max(4.2, width * 0.95);
  const api = {
    list: names,
    pose: setPose,
    view: setView,
    spin(on = true) { state.spin = !!on; },
    // Camera `distance` metres out, `height` up, `side` metres along the row.
    shot(d = distance, height = 1.25, side = 0, lookY = 0.95) {
      window.__setShot?.({ cam: [side, height, d, side, lookY, 0].join(",") });
    },
    strip,
    play,
    actors,
  };
  if (SCENARIOS[params.strip]) strip(params.strip, { from: Number(params.from) || 0, ...(params.to ? { to: Number(params.to) } : {}), weapon: params.weapon });
  if (typeof window !== "undefined") window.__bodies = api;
  return { cam: [0, 1.3, distance], target: [0, 0.95, 0], update };
}
