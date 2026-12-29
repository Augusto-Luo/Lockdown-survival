// What the player is told about their own squad, and how a room's settings and seats become a match.
// Pure functions over the rules and the roster (no DOM), so they run in Node unit tests; the raid
// (src/raid/raid.js) feeds the results to the HUD, the map and the radio.
import { BOUNTY } from "./bounty-config.js";
import { isSkirmish, skirmishConfig } from "./skirmish-config.js";

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const metres = (a, b) => `${Math.round(flat(a, b))} 米`;

// The rules a raid runs on: BOUNTY as it is (its clock is the match's own affair), or a skirmish's.
export function matchConfig(settings, config = BOUNTY) {
  return isSkirmish(settings) ? skirmishConfig(settings, config) : config;
}

// Names within one squad stay tellable apart: two bots of the same type get a number.
export function distinctNames(names) {
  return names.map((name, index) => names.filter((other) => other === name).length < 2 ? name :
    `${name} ${names.slice(0, index + 1).filter((other) => other === name).length}`);
}

// One entry per squadmate, in seat order: { id, name, state: "up" | "downed" | "dead" | "gone", health: 0..1,
// armor: 0..1 of the vest left (null without one), armorGrade: 1..3 by how much it holds, note, pos }.
export function squadmates({ rules, roster, id }) {
  const from = roster.get(id)?.body.pos;
  return roster.mates(id).map((mate) => {
    const state = rules.statusOf(mate.id), body = mate.body, far = metres(body.pos, from), out = state === "dead" || state === "gone";
    return {
      id: mate.id,
      name: mate.name,
      state,
      health: out ? 0 : body.maxHp ? body.hp / body.maxHp : 1,
      armor: body.maxArmor > 0 ? (out ? 0 : Math.max(0, Math.min(1, (body.armorDurability || 0) / body.maxArmor))) : null,
      armorGrade: body.maxArmor > 0 ? (body.maxArmor <= 40 ? 1 : body.maxArmor <= 65 ? 2 : 3) : 0,
      note: state === "dead" ? "阵亡" : state === "gone" ? "已撤离" : state === "downed" ? `倒地 ${Math.ceil(rules.bleedLeft(mate.id))} 秒 · ${far}` : far,
      pos: body.pos,
    };
  });
}

// The line on the downed screen: who is picking us up, and how long they still need. Nobody: nothing.
export function rescueLine({ rules, roster, id }) {
  for (const mate of roster.mates(id).filter((entry) => rules.isUp(entry.id))) {
    const hold = rules.prompt(mate.id);
    if (hold?.kind === "revive" && hold.target === id && hold.progress > 0)
      return `${mate.name} · ${((1 - hold.progress) * hold.seconds).toFixed(1)}s`;
  }
  return "";
}

// The two lines in the corner of a hunt's screen: how far this squad is (rules.task), and, from the
// moment it may, that it can also leave.
export const taskLine = ({ done, of }) => `揭示真相（${done}/${of}）`;
export const LEAVE_LINE = "撤离";

// The end screen of a squad that got out without the Boss's core: alive, and not done. cores: what it
// carried out; seconds: what the next match opens with on top (src/match/carryover.js); there: whether
// this player was with them.
export function leaveReport({ name, cores = 0, seconds = 0, there = true }) {
  return {
    partial: true, mode: "partial", sting: "撤离成功", code: "OUT ALIVE // CONTRACT OPEN", title: there ? "撤离成功" : "小队已撤离",
    kicker: "DEBRIEF // 对局报告 · 任务未完成",
    line: `任务未完成：${name}没有带出首领核心。${seconds > 0 ? `下一局开局时间 +${seconds} 秒。` : ""}`,
    heldLabel: "带出时核", heldText: `${cores} 枚`,
  };
}

// What killed somebody, as a fact and nothing more: the one line the end of a hunt has to say.
// by: whoever fired last, as the roster has them (or null). cause: the rules' own word for it.
export function deathLine({ cause, by = null, title = null, over = null } = {}) {
  if (over === "timeout") return "计时归零";
  if (cause === "bleed") return "流血身亡";
  if (cause === "left") return "中途离开";
  if (title) return `被「${title}」击杀`;
  return by?.name ? `被 ${by.name} 击杀` : "阵亡";
}
