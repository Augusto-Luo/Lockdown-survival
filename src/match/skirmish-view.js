// 3v3 对抗: what the player is told. Pure functions over the rules and the roster (no DOM), so they
// run in Node unit tests; the raid (src/raid/raid.js) feeds the results to the HUD, the pause menu,
// the spectator's bar and the end screens, the front (src/raid/front.js) to the lobby and the intro.
import { SKIRMISH, arenaDef, modeDef, roundCap } from "./skirmish-config.js";

const teamsOf = (rules) => rules.config.teams;
const nameOf = (rules, id) => teamsOf(rules).find((team) => team.id === id)?.name || id;
const other = (rules, own) => teamsOf(rules).find((team) => team.id !== own)?.id;
const mmss = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;

// Members of `team` still on their feet, and how many there are.
export function standingOf(rules, roster, team) {
  const members = roster.members(team).filter((entry) => entry.kind !== "garrison");
  return { up: members.filter((entry) => rules.statusOf(entry.id) === "up").length, total: members.length };
}

// The score plate: { kicker, teams: [{ id, name, wins, own }, ...] } in the config's order.
export function skirmishScore(rules, own) {
  const { round, score } = rules.state, rounds = rules.config.skirmish;
  return {
    kicker: `ROUND ${String(round.n).padStart(2, "0")} // 先取 ${rounds.roundsToWin} 分`,
    teams: teamsOf(rules).map((team) => ({ id: team.id, name: team.name, wins: score[team.id] || 0, own: team.id === own })),
  };
}

// "苍狼 2 : 1 猎犬"
export const scoreText = (rules) => teamsOf(rules).map((team, index) =>
  (index ? `${rules.state.score[team.id] || 0} ${team.name}` : `${team.name} ${rules.state.score[team.id] || 0}`)).join(" : ");

// The contract column in a skirmish: the round, then both squads' head counts.
export function skirmishRows(rules, roster, own) {
  const { round } = rules.state, rival = other(rules, own);
  const ours = standingOf(rules, roster, own), theirs = standingOf(rules, roster, rival);
  const phase = round.phase === "freeze" ? { text: `预备 · ${Math.ceil(round.left)} 秒`, tone: "free" }
    : round.phase === "live" ? { text: "交战中", tone: "" }
      : { text: round.winner ? `${nameOf(rules, round.winner)}胜` : "平局", tone: round.winner === own ? "own" : round.winner ? "hot" : "" };
  return [
    { id: "round", name: `第 ${round.n} 回合`, ...phase },
    { id: "ours", name: `${nameOf(rules, own)}（本队）`, text: `站立 ${ours.up} / ${ours.total}`, tone: ours.up ? "own" : "done" },
    { id: "theirs", name: nameOf(rules, rival), text: `站立 ${theirs.up} / ${theirs.total}`, tone: theirs.up ? "hot" : "done" },
  ];
}

export function skirmishGoal(rules, roster, own, { downed = false, dead = false } = {}) {
  const { round } = rules.state, rival = other(rules, own);
  if (round.phase === "freeze") return `预备 · ${Math.ceil(round.left)} 秒后开战，本回合双方换边`;
  if (round.phase === "result") return `本回合结束 · ${round.winner ? `${nameOf(rules, round.winner)}胜` : "平局"} · 下一回合即将开始`;
  if (dead) return "你已阵亡 · 下一回合自动重新部署";
  if (downed) return "等待队友救援 · WASD 爬行";
  const theirs = standingOf(rules, roster, rival);
  return `歼灭${nameOf(rules, rival)}小队 · 对手还站着 ${theirs.up} 人`;
}

// The line under the clock on the sector map and on the spectator's bar.
export function skirmishStatus(rules, roster, clockText) {
  const squads = teamsOf(rules).map((team) => {
    const { up, total } = standingOf(rules, roster, team.id);
    return `${team.name} ${up}/${total}`;
  });
  const { round } = rules.state;
  const phase = round.phase === "freeze" ? `预备 ${Math.ceil(round.left)}` : round.phase === "result" ? "回合结束" : `剩余 ${clockText}`;
  return `第 ${round.n} 回合 · ${scoreText(rules)} · ${squads.join(" · ")} · ${phase}`;
}

// What the rules decided, in the player's terms: [won, report] for the end screens, or null when
// the reason is not a skirmish's own (the match was called off: the caller says that).
export function skirmishVerdict(over, rules, own) {
  const score = scoreText(rules), played = rules.state.history.length;
  const report = { code: `SKIRMISH // ${score.replace(/[^\d:]/g, "").replace(":", " : ")} // ${played} ROUNDS`, score };
  if (over.reason === "rounds" || (over.reason === "cap" && over.winner)) {
    const how = over.reason === "cap" ? `打满 ${rules.config.skirmish.cap} 回合，按胜场多的一方判胜。` : `先拿下 ${rules.config.skirmish.roundsToWin} 个回合。`;
    if (over.winner === own) return [true, { ...report, sting: "对抗获胜", title: "拿下对局", line: `${score}。你的小队${how}` }];
    return [false, { ...report, sting: "对抗失利", title: `${nameOf(rules, over.winner)}获胜`, line: `${score}。${nameOf(rules, over.winner)}${how}` }];
  }
  if (over.reason === "cap") return [false, { ...report, draw: true, sting: "平局", title: "战成平手", line: `${score}。打满 ${rules.config.skirmish.cap} 回合仍未分出胜负，本局平局。` }];
  return null;
}

// The round history as chips for the end screens: [{ text, tone }].
export function roundChips(rules, own) {
  const REASON = { wipe: "全歼", timeout: "人数占优", vitals: "状态占优", draw: "平局" };
  return rules.state.history.map((entry) => ({
    text: `R${entry.n} ${entry.winner ? nameOf(rules, entry.winner) : "—"} · ${REASON[entry.reason] || entry.reason}`,
    tone: entry.winner === own ? "pos" : entry.winner ? "neg" : "",
  }));
}

// A room's settings as the lobby and the deployment sequence word them.
//   { mode, modeName, arena, arenaName, arenaLine, rounds, cap, facts: [[label, value]], timeline: [{ k, t, d }], intro: { head, notes } }
export function skirmishBrief(settings = {}) {
  const arena = arenaDef(settings.arena), mode = modeDef("skirmish");
  const rounds = SKIRMISH.roundsOptions.includes(settings.roundsToWin) ? settings.roundsToWin : SKIRMISH.roundsToWin;
  const cap = roundCap(rounds);
  return {
    mode: mode.id, modeName: mode.name, arena: arena.id, arenaName: arena.name, arenaLine: arena.line, rounds, cap,
    facts: [["模式", `3V3 ${mode.name.replace("3v3 ", "")}`], ["战场", arena.name], ["赛制", `先取 ${rounds} 回合`], ["回合时长", mmss(SKIRMISH.roundSeconds)]],
    timeline: [
      { k: "01", t: "预备", d: `两队各在${arena.name}一端落位，${SKIRMISH.freezeSeconds} 秒预备期内不能移动和开火。` },
      { k: "02", t: "歼灭", d: "让对方小队没有人站着即拿下回合。倒地可被队友救起一次，每回合重置。" },
      { k: "03", t: "到时判定", d: `${mmss(SKIRMISH.roundSeconds)} 到时：站立人数多的一方胜，相同则比生命与护甲总和，再相同算平局不计分。` },
      { k: "04", t: "换边再战", d: `回合之间全员回到出生点、装备补满、双方换边。先取 ${rounds} 回合获胜，最多 ${cap} 回合。` },
    ],
    intro: {
      head: `3V3 SQUAD SKIRMISH | FIRST TO ${rounds} | ${arena.code}`,
      notes: [`ROUND ${mmss(SKIRMISH.roundSeconds)} · ${cap} ROUNDS MAX`, "NO GARRISON · NO BOUNTY · KITS ONLY"],
    },
  };
}
