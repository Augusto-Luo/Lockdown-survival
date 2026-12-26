// 3v3 对抗: what the player is told. Pure functions over the rules and the roster (no DOM), so they
// run in Node unit tests; the raid (src/raid/raid.js) feeds the results to the HUD, the pause menu,
// the spectator's bar and the end screens, the front (src/raid/front.js) to the lobby and the intro.
import { SKIRMISH, arenaDef, killsToWin, ladderDef, modeDef } from "./skirmish-config.js";

const teamsOf = (rules) => rules.config.teams;
const nameOf = (rules, id) => teamsOf(rules).find((team) => team.id === id)?.name || id;
const other = (rules, own) => teamsOf(rules).find((team) => team.id !== own)?.id;
const mmss = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
const rungs = (rules) => rules.config.skirmish.ladder;

// Members of `team` still on their feet, and how many there are.
export function standingOf(rules, roster, team) {
  const members = roster.members(team).filter((entry) => entry.kind !== "garrison");
  return { up: members.filter((entry) => rules.statusOf(entry.id) === "up").length, total: members.length };
}

// A squad's place on the ladder: { level (from 0), step (from 1), of, kills, need, gun, next, progress 0..1 }.
// `next` is the gun after this one, null on the last rung.
export function ladderOf(rules, team) {
  const ladder = rungs(rules), need = rules.config.skirmish.killsPerLevel;
  const { level, kills } = rules.state.ladder[team] || { level: 0, kills: 0 };
  return {
    level, step: level + 1, of: ladder.length, kills, need,
    gun: ladderDef(level, ladder), next: level < ladder.length - 1 ? ladderDef(level + 1, ladder) : null,
    progress: Math.min(1, (level * need + kills) / (ladder.length * need)),
  };
}

// The score plate: { kicker, teams: [{ id, name, wins, own, of, progress, gun }, ...] } in the
// config's order. `wins` is the rung the squad is on, counted from 1.
export function skirmishScore(rules, own) {
  const ladder = rungs(rules);
  return {
    kicker: `ARMS RACE // 共 ${ladder.length} 把 · 末位击杀获胜`,
    teams: teamsOf(rules).map((team) => {
      const at = ladderOf(rules, team.id);
      return { id: team.id, name: team.name, wins: at.step, own: team.id === own, of: at.of, progress: at.progress, gun: at.gun.name };
    }),
  };
}

// "苍狼 3 : 5 猎犬" (rungs, counted from 1)
export const scoreText = (rules) => teamsOf(rules).map((team, index) => {
  const step = ladderOf(rules, team.id).step;
  return index ? `${step} ${team.name}` : `${team.name} ${step}`;
}).join(" : ");

const rungText = (at) => `${at.gun.name} · ${at.step}/${at.of}${at.need > 1 ? ` · 本级 ${at.kills}/${at.need}` : ""}`;

// The contract column in a skirmish: the phase, then both squads' rung and gun.
export function skirmishRows(rules, roster, own) {
  const { phase, left } = rules.state, rival = other(rules, own);
  const ours = ladderOf(rules, own), theirs = ladderOf(rules, rival);
  return [
    { id: "round", name: "武器升级", ...(phase === "freeze" ? { text: `预备 · ${Math.ceil(left)} 秒`, tone: "free" } : { text: "交战中", tone: "" }) },
    { id: "ours", name: `${nameOf(rules, own)}（本队）`, text: rungText(ours), tone: "own" },
    { id: "theirs", name: nameOf(rules, rival), text: rungText(theirs), tone: "hot" },
  ];
}

export function skirmishGoal(rules, roster, own, { dead = false, respawn = 0 } = {}) {
  const { phase, left } = rules.state;
  if (phase === "freeze") return `预备 · ${Math.ceil(left)} 秒后开战`;
  if (dead) return respawn > 0 ? `你已阵亡 · ${Math.ceil(respawn)} 秒后重新部署` : "你已阵亡";
  const at = ladderOf(rules, own), more = at.need - at.kills;
  if (!at.next) return `最后一把 · 用 ${at.gun.name} 再击杀 ${more} 人获胜`;
  return `再击杀 ${more} 人 · 全队换装 ${at.next.name}`;
}

// The line under the clock on the sector map and on the spectator's bar.
export function skirmishStatus(rules, roster, clockText) {
  const squads = teamsOf(rules).map((team) => {
    const at = ladderOf(rules, team.id);
    return `${team.name} ${at.gun.name} ${at.step}/${at.of}`;
  });
  const { phase, left } = rules.state;
  return `武器升级 · ${squads.join(" · ")} · ${phase === "freeze" ? `预备 ${Math.ceil(left)}` : `剩余 ${clockText}`}`;
}

// What the rules decided, in the player's terms: [won, report] for the end screens, or null when
// the reason is not a skirmish's own (the match was called off: the caller says that).
export function skirmishVerdict(over, rules, own) {
  const score = scoreText(rules), ladder = rungs(rules);
  const report = { code: `ARMS RACE // ${score.replace(/[^\d:]/g, "").replace(":", " : ")} // ${ladder.length} GUNS`, score };
  const last = ladderDef(ladder.length - 1, ladder).name;
  if (over.winner) {
    const how = over.reason === "ladder" ? `用最后一把 ${last} 完成了击杀。`
      : over.reason === "forfeit" ? "对手全部退出了对局。" : "时间到，武器等级领先。";
    if (over.winner === own) return [true, { ...report, sting: "对抗获胜", title: "拿下对局", line: `${score}。你的小队${how}` }];
    return [false, { ...report, sting: "对抗失利", title: `${nameOf(rules, over.winner)}获胜`, line: `${score}。${nameOf(rules, over.winner)}${how}` }];
  }
  if (over.reason === "timeout") return [false, { ...report, draw: true, sting: "平局", title: "战成平手", line: `${score}。时间到，双方武器等级和本级击杀都相同，本局平局。` }];
  return null;
}

// Both squads' ladders as chips for the end screens: [{ text, tone }].
export function ladderChips(rules, own) {
  return teamsOf(rules).map((team) => {
    const at = ladderOf(rules, team.id);
    return { text: `${team.name} · ${at.gun.name} ${at.step}/${at.of} · 击杀 ${rules.state.score[team.id] || 0}`, tone: team.id === own ? "pos" : "neg" };
  });
}

// A room's settings as the lobby and the deployment sequence word them.
//   { mode, modeName, arena, arenaName, arenaLine, kills, total, guns, facts: [[label, value]], timeline: [{ k, t, d }], intro: { head, notes } }
export function skirmishBrief(settings = {}) {
  const arena = arenaDef(settings.arena), mode = modeDef("skirmish");
  const kills = SKIRMISH.killsOptions.includes(settings.killsPerLevel) ? settings.killsPerLevel : SKIRMISH.killsPerLevel;
  const guns = SKIRMISH.ladder.map((id, index) => ladderDef(index));
  const total = killsToWin(kills), first = guns[0].name, last = guns[guns.length - 1].name;
  return {
    mode: mode.id, modeName: mode.name, arena: arena.id, arenaName: arena.name, arenaLine: arena.line, kills, total, guns,
    facts: [["模式", "3V3 武器升级"], ["战场", arena.name], ["赛制", `${guns.length} 把武器 · 每级 ${kills} 杀`], ["对局时长", mmss(SKIRMISH.matchSeconds)]],
    timeline: [
      { k: "01", t: "预备", d: `两队各在${arena.name}一端落位，全员手持 ${first}，${SKIRMISH.freezeSeconds} 秒预备期内不能移动和开火。` },
      { k: "02", t: "击杀升级", d: `小队每击杀 ${kills} 人，全队立刻换到下一把武器：进度全队共享，补给补满，并随机补发一颗破片手雷或闪光弹。` },
      { k: "03", t: "阵亡重生", d: `没有倒地：生命归零即阵亡，${SKIRMISH.respawnSeconds} 秒后在战场一端重新部署，带着小队当前的武器，落地 ${SKIRMISH.shieldSeconds} 秒内无敌。` },
      { k: "04", t: "终结", d: `武器共 ${guns.length} 把，由弱到强。用最后一把 ${last} 完成击杀的小队获胜（共需 ${total} 次击杀）；${mmss(SKIRMISH.matchSeconds)} 到时按武器等级判定。` },
    ],
    intro: {
      head: `3V3 ARMS RACE | ${guns.length} GUNS | ${arena.code}`,
      notes: [`${total} KILLS TO WIN · ${mmss(SKIRMISH.matchSeconds)}`, "NO GARRISON · NO BOUNTY · SHARED LADDER"],
    },
  };
}
