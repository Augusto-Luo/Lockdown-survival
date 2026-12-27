// Character sheet for the procedural bodies: ?show=enemies&eshow=bodies
//
//   set=operators | bots | robots | all | warden:alpha,boss,...   which bodies, left to right
//   pose=stand | aim | walk | run | crouch | reload | melee | dead | downed | crawl | revive | mix
//   view=front | 34 | side | back | 34b | <degrees>   how far every body is turned
//   spin=1        slow turntable        team=<id or rrggbb>   colour for bodies given without one
//   dark=1        no extra studio light (the renderer's own dusk light only)
//   flat=1        strong ambient fill, to inspect shaded sides
//
// The same controls are live on window.__bodies: pose(name), view(name or
// degrees), spin(on), shot(distance, height, side) and list.
import { AmbientLight, DirectionalLight, Vector3 } from "../../vendor/three-r180.js";
import { createRobotThreats } from "./robot-threats.js";
import { ENEMY_DIFFICULTY } from "../difficulty.js";
import { createOperator, updateHumanShell } from "../human-shells.js";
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
  const state = { yaw: 0, spin: !!params.spin, time: 0 };
  function setPose(name) {
    actors.forEach((actor, index) => {
      const pose = name === "mix" ? POSES[index % POSES.length] : POSES.includes(name) ? name : "stand";
      actor.pose = pose;
      actor.time = 0;
      const e = actor.enemy;
      Object.assign(e, { alive: pose !== "dead", mode: pose === "aim" || pose === "crouch" ? "engage" : "patrol", es: null, flare: 0 });
      e.anim = { crouch: pose === "crouch" ? 1 : 0 };
      e.dieRoll = ((index * 0.37) % 1) * (index % 2 ? -1 : 1);
      e.pos.set(0, 0, 0);
    });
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
    actors,
  };
  if (typeof window !== "undefined") window.__bodies = api;
  return { cam: [0, 1.3, distance], target: [0, 0.95, 0], update };
}
