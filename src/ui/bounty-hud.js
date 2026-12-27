// Bounty match HUD layer, laid out around the edges so the middle of the screen stays clear:
//   top left      the match clock in a capsule, kills, the minimap
//   top centre    where you are, under the compass
//   top right     the contract as slim rows (goal, key, gate, bounty) and the team's perks
//   lower left    both squadmates, above the player's own armour and health
//   bottom centre the second jump and the grenade, beside the operator skill
// plus map-wide broadcasts, the gate countdown, the downed screen, the flashbang white-out and the
// sector map. It hangs off the main HUD root, so it shows and hides with it.
import { itemIcon } from "./item-icons.js";
import { Vector3 } from "../vendor/three-r180.js";
import { REGIONS } from "../world/regions.js";
import { locationLabel } from "../world/region-query.js";

// The art book's play plate (docs/artbook, plates.play): game (x, z) -> image fraction.
const PLATE = { x0: -130.5, z0: -181, w: 293.4008, h: 321.5501 };
// the map canvas cannot read CSS variables: these repeat the --ax-* palette of ui/acid.css
const LIME = "#c1fe04", RED = "#ff3b3b", BONE = "#e9e9e4", AMBER = "#ffb020", CYAN = "#7fe8ff", INK = "#0b0c0d";
// Industrial GRID has Latin glyphs only and runs wide; Chinese marks fall back to the system face.
const GRID_FACE = '"Industrial GRID", "PingFang SC", "Microsoft YaHei", sans-serif';
const isLatin = (text) => /^[\x20-\x7e]*$/.test(text);
export const clock = (seconds) => {
  const s = Math.max(0, Math.ceil(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

const zoneLabels = REGIONS.zones.map((zone) => {
  const x = zone.poly.reduce((sum, p) => sum + p[0], 0) / zone.poly.length;
  const z = zone.poly.reduce((sum, p) => sum + p[1], 0) / zone.poly.length;
  return { code: zone.code, x, z };
});

export function createBountyHud(context) {
  const root = document.createElement("div");
  root.className = "bh";
  root.innerHTML = `
    <div class="bh-top">
      <div class="bh-time"><span class="bh-clock"><b data-bh="clock">20:00</b></span><span class="bh-kills"><i>击杀</i><b data-bh="kills">0</b></span></div>
      <div class="bh-map"><canvas width="400" height="438"></canvas><kbd>M</kbd></div>
      <div class="bh-loc" data-bh="loc"></div>
    </div>
    <div class="bh-contract">
      <div class="bh-score" data-bh="score" hidden>
        <span class="bh-score-k" data-bh="score-k"></span>
        <p class="bh-score-line"><b data-bh="score-a"></b><i data-bh="score-an">0</i><u>:</u><i data-bh="score-bn">0</i><b data-bh="score-b"></b></p>
        <div class="bh-ladder" data-bh="ladder" hidden>
          <p data-side="a"><span data-bh="ladder-ag"></span><em><i data-bh="ladder-af"></i></em></p>
          <p data-side="b"><span data-bh="ladder-bg"></span><em><i data-bh="ladder-bf"></i></em></p>
        </div>
      </div>
      <div class="bh-row"><em>目标</em><p class="bh-goal" data-bh="goal"></p></div>
      <ul class="bh-bounties" data-bh="bounties"></ul>
      <div class="bh-perks" data-bh="perks"></div>
    </div>
    <div class="bh-mates" data-bh="mates"></div>
    <div class="bh-abil">
      <div class="bh-ab bh-jump ready" data-bh="jump">
        <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M7 17l9-8 9 8M7 25l9-8 9 8"/></svg>
        <em data-bh="jump-left"></em><span class="bh-ab-meter"><i data-bh="jump-bar"></i></span><kbd>SPACE</kbd>
      </div>
      <div class="bh-ab bh-throw empty" data-bh="throw">
        ${itemIcon("frag")}
        <b data-bh="throw-name"></b><em data-bh="throw-count"></em><span data-bh="throw-other"></span><kbd>G</kbd>
      </div>
    </div>
    <div class="bh-cast" role="status" aria-live="polite"><i></i><span class="bh-cast-k">全图播报</span><b></b></div>
    <div class="bh-gate" hidden>
      <span class="bh-k" data-bh="gate-label">GATE // 地下闸门开启中</span><b data-bh="gate-clock">20</b>
      <span class="bh-gate-bar"><i data-bh="gate-bar"></i></span>
    </div>
    <div class="bh-down" hidden>
      <div class="bh-down-card">
        <span class="bh-k">OPERATOR DOWN // 你已倒地</span>
        <b data-bh="down-clock">30</b>
        <p data-bh="down-text"></p>
        <span class="bh-down-bar"><i data-bh="down-bar"></i></span>
      </div>
    </div>
    <div class="bh-redeploy" hidden>
      <div class="bh-re-card">
        <header><span class="bh-k">KIA // 阵亡</span><span class="bh-k" data-bh="re-line"></span></header>
        <div class="bh-re-main">
          <b data-bh="re-clock">5</b><i data-bh="re-tenth">.0</i>
          <p><span class="bh-k">REDEPLOY // 重新部署</span><em data-bh="re-gun"></em></p>
        </div>
        <span class="bh-re-bar"><i data-bh="re-bar"></i></span>
        <footer><span>对局仍在进行 · 结束后结算</span><kbd>ESC</kbd><span>暂停 / 离开</span></footer>
      </div>
    </div>
    <div class="bh-big" hidden><div class="bh-big-frame"><canvas width="1100" height="1206"></canvas>
      <header><span class="mx-k">SECTOR FOLD // 战区态势</span><b data-bh="big-line"></b></header>
      <footer><span><i class="k-elite"></i>精英据点</span><span><i class="k-gate"></i>地堡闸门</span><span><i class="k-key"></i>密钥</span><span><i class="k-lair"></i>Boss</span><span><i class="k-exit"></i>本队撤离点</span><span><i class="k-bounty"></i>赏金</span><span class="sk"><i class="k-arena"></i>战场边界</span><span class="all"><i class="k-mate"></i>队友</span><span class="all"><kbd>M</kbd> 关闭</span></footer></div></div>
    <div class="bh-flash"></div>`;
  context.hud.root.appendChild(root);
  const field = (name) => root.querySelector(`[data-bh="${name}"]`);
  const mini = root.querySelector(".bh-map canvas"), big = root.querySelector(".bh-big canvas");
  const bigPanel = root.querySelector(".bh-big"), cast = root.querySelector(".bh-cast"), down = root.querySelector(".bh-down");
  const castText = cast.querySelector("b"), mates = field("mates"), bounties = field("bounties");
  const redeploy = root.querySelector(".bh-redeploy");
  const gate = root.querySelector(".bh-gate"), flash = root.querySelector(".bh-flash"), perks = field("perks"), thrown = field("throw"), jump = field("jump");
  const image = new Image();
  let imageReady = false;
  image.onload = () => { imageReady = true; };
  image.src = `${import.meta.env?.BASE_URL || "./"}campus/minimap.jpg`;
  const shown = {};
  const forward = new Vector3();
  const queue = [];
  let drawIn = 0, locIn = 0, pulse = 0, castLeft = 0;

  // Only touch the DOM when a value changes: this runs every frame.
  function set(name, value, apply) {
    if (shown[name] === value) return;
    shown[name] = value;
    apply ? apply(value) : (field(name).textContent = value);
  }
  // Rows that were rebuilt start empty: drop what their old selves showed (keys "b0-name", "m1-bar", …).
  function forget(prefix) {
    for (const key of Object.keys(shown)) if (key.startsWith(prefix) && /^\d/.test(key.slice(prefix.length))) delete shown[key];
  }

  function diamond(g, x, y, r) {
    g.beginPath();
    g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y);
    g.closePath();
  }

  function draw(canvas, view, detailed) {
    const g = canvas.getContext("2d"), w = canvas.width, h = canvas.height;
    const px = (x) => ((x - PLATE.x0) / PLATE.w) * w, pz = (z) => ((z - PLATE.z0) / PLATE.h) * h;
    const unit = detailed ? 2.1 : 1.5; // canvases are drawn at about twice their CSS size
    g.clearRect(0, 0, w, h);
    g.fillStyle = "#0a0b09";
    g.fillRect(0, 0, w, h);
    if (imageReady) {
      g.globalAlpha = 0.62;
      g.drawImage(image, 0, 0, w, h);
      g.globalAlpha = 1;
    }
    if (detailed) {
      g.font = `900 19px ${GRID_FACE}`;
      g.textAlign = "center";
      for (const label of zoneLabels) {
        g.fillStyle = "rgba(5, 5, 5, 0.6)";
        g.fillRect(px(label.x) - 26, pz(label.z) - 20, 52, 26);
        g.fillStyle = "rgba(237, 241, 230, 0.7)";
        g.fillText(label.code, px(label.x), pz(label.z) - 2);
      }
    }
    g.lineJoin = "miter";
    // 3v3 对抗: the arena's limit (the tower's fence, the hall's walls), and the map outside it dimmed
    if (view.ring?.length) {
      const trace = () => {
        g.beginPath();
        view.ring.forEach((corner, index) => (index ? g.lineTo(px(corner.x), pz(corner.z)) : g.moveTo(px(corner.x), pz(corner.z))));
        g.closePath();
      };
      g.save();
      g.beginPath();
      g.rect(0, 0, w, h);
      view.ring.forEach((corner, index) => (index ? g.lineTo(px(corner.x), pz(corner.z)) : g.moveTo(px(corner.x), pz(corner.z))));
      g.closePath();
      g.fillStyle = "rgba(5, 5, 5, 0.5)";
      g.fill("evenodd");
      trace();
      g.strokeStyle = INK;
      g.lineWidth = 3.4 * unit;
      g.stroke();
      trace();
      g.setLineDash([7 * unit, 4 * unit]);
      g.lineDashOffset = -pulse * 6 * unit;
      g.strokeStyle = LIME;
      g.lineWidth = 1.7 * unit;
      g.stroke();
      g.restore();
    }
    const frame = (x, y, r, colour, text, weight = 2.5) => {
      g.fillStyle = "rgba(5, 5, 5, 0.75)";
      g.fillRect(x - r, y - r, r * 2, r * 2);
      g.strokeStyle = colour;
      g.lineWidth = weight;
      g.strokeRect(x - r, y - r, r * 2, r * 2);
      g.fillStyle = colour;
      // one Chinese character fills the frame; a code ("东1") or Latin text is set smaller to fit
      g.font = `${isLatin(text) ? 900 : 700} ${Math.round(r * (isLatin(text) || text.length > 1 ? 1.05 : 1.35))}px ${GRID_FACE}`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText(text, x, y + 1);
      g.textBaseline = "alphabetic";
    };
    // elite strongholds: a red triangle until our team knows the place is empty
    for (const elite of view.elites || []) {
      const x = px(elite.pos.x), y = pz(elite.pos.z), r = 8 * unit;
      g.beginPath();
      g.moveTo(x, y - r); g.lineTo(x + r, y + r * 0.8); g.lineTo(x - r, y + r * 0.8);
      g.closePath();
      g.fillStyle = elite.cleared ? "rgba(5, 5, 5, 0.6)" : RED;
      g.fill();
      g.strokeStyle = elite.cleared ? "rgba(237, 241, 230, 0.45)" : INK;
      g.lineWidth = 2;
      g.stroke();
      if (detailed && !elite.cleared) {
        g.font = '600 20px "Noto Sans SC", sans-serif';
        g.textAlign = "center";
        g.fillStyle = INK;
        g.fillText(elite.perk, px(elite.pos.x) + 1, y + r + 23);
        g.fillStyle = BONE;
        g.fillText(elite.perk, px(elite.pos.x), y + r + 22);
      }
    }
    // the eight bunker doors: amber while sealed, blinking red while they open, lime once open
    for (const door of view.gates || []) {
      const opening = view.gateState === "opening";
      const colour = view.gateState === "open" ? LIME : opening && pulse % 0.5 < 0.25 ? RED : AMBER;
      frame(px(door.pos.x), pz(door.pos.z), (detailed ? 8 : 6) * unit, colour, detailed ? door.short : "", opening ? 3.5 : 2.5);
    }
    // what our team knows is lying around: a key (amber) or a perk chip (cyan)
    for (const item of view.items || []) {
      const x = px(item.pos.x), y = pz(item.pos.z), r = (item.kind === "key" ? 7 : 5) * unit;
      diamond(g, x, y, r);
      g.fillStyle = item.kind === "key" ? AMBER : CYAN;
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 2;
      g.stroke();
    }
    // our own way out; blinking while the carrier stands on it
    if (view.exit) frame(px(view.exit.pos.x), pz(view.exit.pos.z), 8 * unit, LIME, "撤", view.exit.busy && pulse % 0.5 < 0.25 ? 4.5 : 2.5);
    // the lair: a red cross while the Boss lives
    if (view.lair?.alive) {
      const x = px(view.lair.pos.x), y = pz(view.lair.pos.z), r = 8 * unit;
      g.strokeStyle = INK;
      g.lineWidth = 7;
      g.beginPath(); g.moveTo(x - r, y - r); g.lineTo(x + r, y + r); g.moveTo(x + r, y - r); g.lineTo(x - r, y + r); g.stroke();
      g.strokeStyle = RED;
      g.lineWidth = 3.5;
      g.stroke();
    }
    // bounties: on the ground a steady diamond; in someone's hands the last position given away
    for (const bounty of view.bounties || []) {
      const x = px(bounty.pos.x), y = pz(bounty.pos.z), r = 9 * unit;
      const colour = bounty.own ? LIME : bounty.state === "ground" ? BONE : RED;
      if (bounty.state === "carried" && !bounty.own) {
        const age = Math.min(1, bounty.age / 5);
        g.beginPath();
        g.arc(x, y, r + age * 16 * unit, 0, Math.PI * 2);
        g.strokeStyle = `rgba(255, 59, 47, ${(1 - age) * 0.8})`;
        g.lineWidth = 2;
        g.stroke();
      }
      diamond(g, x, y, r);
      g.fillStyle = colour;
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 2;
      g.stroke();
    }
    for (const mate of view.mates || []) {
      const x = px(mate.pos.x), y = pz(mate.pos.z), r = 5.5 * unit;
      if (mate.state === "downed" && pulse % 0.6 >= 0.36) continue;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fillStyle = mate.state === "downed" ? RED : LIME;
      g.fill();
      g.strokeStyle = INK;
      g.lineWidth = 2;
      g.stroke();
    }
    // the player: an arrow along the view direction (north is up, -z)
    const r = detailed ? 13 : 11;
    g.save();
    g.translate(px(view.x), pz(view.z));
    g.rotate(Math.atan2(view.dirX, -view.dirZ));
    g.beginPath();
    g.moveTo(0, -r); g.lineTo(r * 0.72, r * 0.8); g.lineTo(0, r * 0.36); g.lineTo(-r * 0.72, r * 0.8);
    g.closePath();
    g.fillStyle = BONE;
    g.fill();
    g.strokeStyle = INK;
    g.lineWidth = 2.5;
    g.stroke();
    g.restore();
  }

  function showCast(entry) {
    castText.textContent = entry.text;
    cast.dataset.tone = entry.tone || "";
    cast.classList.remove("on");
    void cast.offsetWidth;
    cast.classList.add("on");
    castLeft = entry.seconds;
  }

  const api = {
    root,
    get mapOpen() { return !bigPanel.hidden; },
    toggleMap(open = bigPanel.hidden) {
      bigPanel.hidden = !open;
      drawIn = 0;
    },
    // A map-wide announcement. tone: "" (neutral), "own" (good for us) or "hot" (against us).
    broadcast(text, tone = "", seconds = 4.2) {
      if (!text) return;
      const entry = { text, tone, seconds };
      if (castLeft > 0) {
        if (queue.length >= 3) queue.shift();
        queue.push(entry);
      } else showCast(entry);
    },
    reset() {
      api.toggleMap(false);
      queue.length = 0;
      castLeft = 0;
      cast.classList.remove("on");
      down.hidden = true;
      redeploy.hidden = true;
      gate.hidden = true;
      thrown.classList.add("empty");
      flash.style.opacity = "0";
      perks.replaceChildren();
      for (const key of Object.keys(shown)) delete shown[key];
      bounties.replaceChildren();
      mates.replaceChildren();
      drawIn = locIn = 0;
    },
    // state: { timeLeft, hotAt? (seconds left at which the clock turns red: 120), kills, goal, bounties: [{ id, name, text, tone }], mates: [{ name, note, health, state }],
    //          down: { left, max, text } | null, bigLine, perks: [{ id, name, line }], throwable: { name, count, other },
    //          flash: 0..1, gate: { left, total, label? } | null   (label: another countdown uses the same plate),
    //          redeploy: { left, total, gun, line } | null   (3v3 对抗: dead, seconds until put back, the gun the squad is on),
    //          score: { kicker, teams: [{ name, wins, own, of?, progress?, gun? }, …two] } | null   (3v3 对抗: the rung each
    //                   squad is on; with `of` a bar per squad, `of` rungs long, filled to `progress`, named by `gun`),
    //          map: { lair, elites, gates, gateState, items, exit, bounties, mates: [{ pos, state }], ring? } }
    update(dt, state) {
      pulse = (pulse + dt) % 6;
      const pos = context.player.pos;
      set("clock", clock(state.timeLeft));
      set("clock-tone", state.timeLeft <= (state.hotAt ?? 120) ? "hot" : "", (tone) => { field("clock").dataset.tone = tone; });
      set("kills", String(state.kills));
      set("goal", state.goal || "");
      set("score-on", state.score ? "1" : "", (value) => {
        field("score").hidden = !value;
        bigPanel.dataset.mode = value ? "skirmish" : "";
      });
      if (state.score) {
        const [a, b] = state.score.teams;
        set("score-k", state.score.kicker || "");
        set("score-a", a.name);
        set("score-b", b.name);
        set("score-an", String(a.wins));
        set("score-bn", String(b.wins));
        set("score-own", a.own ? "a" : b.own ? "b" : "", (value) => { field("score").dataset.own = value; });
        set("ladder-on", a.of ? String(a.of) : "", (value) => {
          field("ladder").hidden = !value;
          field("ladder").style.setProperty("--n", value || "1");
        });
        if (a.of) {
          for (const [side, team] of [["a", a], ["b", b]]) {
            set(`ladder-${side}g`, `${team.own ? "本队" : "对手"} · ${team.gun} · ${team.wins}/${team.of}`);
            set(`ladder-${side}f`, String(Math.round((team.progress || 0) * 1000)), (value) => { field(`ladder-${side}f`).style.width = `${value / 10}%`; });
          }
        }
      }
      if (bounties.children.length !== state.bounties.length) {
        bounties.replaceChildren(...state.bounties.map(() => {
          const row = document.createElement("li");
          row.innerHTML = "<i></i><b></b><span></span>";
          return row;
        }));
        forget("b"); // new rows are empty: what the old ones showed no longer counts
      }
      state.bounties.forEach((bounty, index) => {
        const row = bounties.children[index];
        set(`b${index}-name`, bounty.name, (value) => { row.children[1].textContent = value; });
        set(`b${index}-text`, bounty.text, (value) => { row.children[2].textContent = value; });
        set(`b${index}-tone`, bounty.tone || "", (value) => { row.dataset.tone = value; });
      });
      set("perks", (state.perks || []).map((perk) => perk.id).join(","), () => {
        perks.replaceChildren(...(state.perks || []).map((perk) => {
          const chip = document.createElement("span");
          chip.textContent = perk.name;
          chip.title = perk.line;
          return chip;
        }));
      });
      const held = state.throwable;
      set("throw-on", held && held.count + held.other > 0 ? "1" : "", (value) => { thrown.classList.toggle("empty", !value); });
      if (held) {
        set("throw-icon", held.kind || "frag", (id) => { thrown.querySelector("svg").outerHTML = itemIcon(id); });
        set("throw-name", held.name);
        set("throw-count", `×${held.count}`);
        set("throw-other", held.other ? "Z" : "");
      }
      // the second jump: ready, or how long until it is
      const jumpLeft = context.player.airJumpLeft || 0, jumpTotal = context.player.tuning?.airJumpCooldown || 10;
      set("jump-on", jumpLeft > 0 ? "" : "1", (value) => { jump.classList.toggle("ready", Boolean(value)); });
      set("jump-left", jumpLeft > 0 ? String(Math.ceil(jumpLeft)) : "");
      set("jump-bar", Math.round((1 - jumpLeft / jumpTotal) * 100), (value) => { field("jump-bar").style.transform = `scaleX(${value / 100})`; });
      set("flash", String(Math.round((state.flash || 0) * 50)), (value) => { flash.style.opacity = String(value / 50); });
      set("gate-on", state.gate ? "1" : "", (value) => { gate.hidden = !value; });
      if (state.gate) {
        set("gate-label", state.gate.label || "GATE // 地下闸门开启中");
        set("gate-tone", state.gate.label ? "ready" : "", (value) => { gate.dataset.tone = value; });
        set("gate-clock", String(Math.ceil(state.gate.left)));
        set("gate-bar", Math.round((1 - state.gate.left / state.gate.total) * 200), (value) => { field("gate-bar").style.transform = `scaleX(${value / 200})`; });
      }
      const squad = state.mates || [];
      if (mates.children.length !== squad.length) {
        mates.replaceChildren(...squad.map(() => {
          const row = document.createElement("div");
          row.className = "bh-mate";
          row.innerHTML = '<span class="bh-mate-face"></span><span class="bh-mate-bars"><span class="bh-mate-armor"><i></i></span><span class="bh-mate-bar"><i></i></span></span><span class="bh-mate-id"><b></b><em></em></span>';
          return row;
        }));
        forget("m");
      }
      squad.forEach((mate, index) => {
        const row = mates.children[index];
        set(`m${index}-name`, mate.name, (value) => {
          row.querySelector("b").textContent = value;
          row.querySelector(".bh-mate-face").textContent = Array.from(value || "?")[0];
        });
        set(`m${index}-note`, mate.note, (value) => { row.querySelector("em").textContent = value; });
        set(`m${index}-state`, mate.state, (value) => { row.dataset.state = value; });
        set(`m${index}-bar`, Math.round(Math.max(0, Math.min(1, mate.health)) * 50), (value) => { row.querySelector(".bh-mate-bar i").style.transform = `scaleX(${value / 50})`; });
        set(`m${index}-armor`, mate.armor == null ? -1 : Math.round(mate.armor * 50), (value) => {
          row.querySelector(".bh-mate-armor").hidden = value < 0;
          row.querySelector(".bh-mate-armor i").style.transform = `scaleX(${Math.max(0, value) / 50})`;
        });
        set(`m${index}-grade`, mate.armorGrade || 0, (value) => { row.dataset.grade = String(value); });
      });
      set("re-on", state.redeploy ? "1" : "", (value) => { redeploy.hidden = !value; });
      if (state.redeploy) {
        const left = Math.max(0, state.redeploy.left), tenths = Math.ceil(left * 10);
        set("re-clock", String(Math.floor(tenths / 10)));
        set("re-tenth", `.${tenths % 10}`);
        set("re-gun", `小队当前武器 · ${state.redeploy.gun}`);
        set("re-line", state.redeploy.line || "");
        // ten lamps, lit one by one as the wait runs out
        set("re-bar", Math.min(10, Math.floor((1 - left / state.redeploy.total) * 10 + 1e-6)), (value) => { field("re-bar").style.width = `${value * 10}%`; });
      }
      set("down-on", state.down ? "1" : "", (value) => { down.hidden = !value; });
      if (state.down) {
        set("down-clock", String(Math.ceil(state.down.left)));
        set("down-text", state.down.text);
        set("down-bar", Math.round((state.down.left / state.down.max) * 200), (value) => { field("down-bar").style.transform = `scaleX(${value / 200})`; });
      }
      if (castLeft > 0 && (castLeft -= dt) <= 0) {
        cast.classList.remove("on");
        if (queue.length) showCast(queue.shift());
      }
      if ((locIn -= dt) <= 0) {
        locIn = 0.4;
        set("loc", locationLabel(pos.x, pos.z, pos.y) || "封锁区外缘");
      }
      if ((drawIn -= dt) <= 0) {
        drawIn = 0.1;
        context.camera.getWorldDirection(forward);
        const view = { ...state.map, x: pos.x, z: pos.z, dirX: forward.x, dirZ: forward.z };
        draw(mini, view, false);
        if (!bigPanel.hidden) {
          draw(big, view, true);
          set("big-line", state.bigLine || "");
        }
      }
    },
  };
  return api;
}
