// What the player is told about their own squad, and how a room's settings and seats become a match.
// Pure functions over the rules and the roster (no DOM), so they run in Node unit tests; the raid
// (src/raid/raid.js) feeds the results to the HUD, the map and the radio.
import { BOUNTY } from "./bounty-config.js";
import { isSkirmish, skirmishConfig } from "./skirmish-config.js";

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const metres = (a, b) => `${Math.round(flat(a, b))} 米`;

// The rules a raid runs on: BOUNTY with the clock the room asked for.
export function matchConfig(settings, config = BOUNTY) {
  if (isSkirmish(settings)) return skirmishConfig(settings, config); // rounds, not the room's clock
  const minutes = Number(settings?.matchMinutes);
  return minutes > 0 ? { ...config, matchSeconds: minutes * 60 } : config;
}

// Names within one squad stay tellable apart: two bots of the same type get a number.
export function distinctNames(names) {
  return names.map((name, index) => names.filter((other) => other === name).length < 2 ? name :
    `${name} ${names.slice(0, index + 1).filter((other) => other === name).length}`);
}

// One entry per squadmate, in seat order: { id, name, state: "up" | "downed" | "dead", health: 0..1,
// armor: 0..1 of the vest left (null without one), armorGrade: 1..3 by how much it holds, note, pos }.
export function squadmates({ rules, roster, id }) {
  const from = roster.get(id)?.body.pos;
  return roster.mates(id).map((mate) => {
    const state = rules.statusOf(mate.id), body = mate.body, far = metres(body.pos, from);
    return {
      id: mate.id,
      name: mate.name,
      state,
      health: state === "dead" ? 0 : body.maxHp ? body.hp / body.maxHp : 1,
      armor: body.maxArmor > 0 ? (state === "dead" ? 0 : Math.max(0, Math.min(1, (body.armorDurability || 0) / body.maxArmor))) : null,
      armorGrade: body.maxArmor > 0 ? (body.maxArmor <= 40 ? 1 : body.maxArmor <= 65 ? 2 : 3) : 0,
      note: state === "dead" ? "阵亡" : state === "downed" ? `倒地 ${Math.ceil(rules.bleedLeft(mate.id))} 秒 · ${far}` : far,
      pos: body.pos,
    };
  });
}

// The line on the downed screen: who is picking us up, else the nearest squadmate who still can.
export function rescueLine({ rules, roster, id }) {
  const from = roster.get(id).body.pos;
  const standing = roster.mates(id).filter((mate) => rules.isUp(mate.id));
  if (!standing.length) return "没有人能来救你";
  for (const mate of standing) {
    const hold = rules.prompt(mate.id);
    if (hold?.kind === "revive" && hold.target === id && hold.progress > 0)
      return `${mate.name}正在救你 · ${((1 - hold.progress) * hold.seconds).toFixed(1)}s`;
  }
  const near = standing.reduce((best, mate) => flat(mate.body.pos, from) < flat(best.body.pos, from) ? mate : best);
  return `等待${near.name}救援 · ${metres(near.body.pos, from)}`;
}

// The radio call when a squadmate is gone for good.
export function lossLine({ rules, roster, id }, lost) {
  const left = roster.mates(id).filter((mate) => mate.id !== lost && rules.statusOf(mate.id) !== "dead");
  return `${roster.get(lost).name}阵亡，${left.length ? `队里还有你和${left.map((mate) => mate.name).join("、")}` : "接下来只有你一个人"}`;
}
