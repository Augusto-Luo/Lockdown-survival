import { simulate } from "./bounty-arena.mjs";

const clock = t => Math.floor(t / 60) + ":" + String(Math.floor(t % 60)).padStart(2, "0");
const seeds = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [1, 2, 3, 4, 5, 6, 7, 8];
const important = new Set(["elite:killed", "core:picked", "core:dropped", "core:given", "elite:arrived", "clock:added", "echo:woken", "leave:earned", "gate:opening", "gate:open", "boss:charging", "boss:shifted", "boss:killed", "bounty:picked", "bounty:dropped", "beacon:started", "beacon:closed", "hunter:downed", "hunter:revived", "hunter:dead", "match:over"]);
for (const seed of seeds) {
  const { time, over, log, casualties } = await simulate(seed);
  console.log("seed", seed);
  for (const e of log.filter(e => important.has(e.type)))
    console.log(clock(e.time), e.type, e.site || e.core || e.gate || e.post || "", e.target ? `-> ${e.target.id}` : "", e.by || e.id || "", e.team || "", e.killer ? `killer=${e.killer}(${e.killerClass})` : "", e.location || "", e.plan || "");
  console.log(clock(time), over.reason, over.winner, "各队伤亡", JSON.stringify(casualties));
}
