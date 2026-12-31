// What the lobby says once to somebody back from a hunt their squad left early (src/match/whispers.js):
// a card over the ground, with a clock on it that runs the wrong way if they brought time out.
import { echoFor } from "../match/whispers.js";

const DIAL = `<svg viewBox="0 0 120 120" aria-hidden="true">
  ${Array.from({ length: 60 }, (_, i) => `<path class="${i % 5 ? "tick" : "tick hour"}" d="M60 ${i % 5 ? 8 : 6}V${i % 5 ? 11 : 16}" transform="rotate(${i * 6} 60 60)"/>`).join("")}
  <path class="hand short" d="M60 66V32"/><path class="hand long" d="M60 70V16"/><circle cx="60" cy="60" r="3.4"/></svg>`;

export function createLobbyEcho(root, { closed = () => {} } = {}) {
  const layer = document.createElement("div");
  layer.className = "lb-echo";
  layer.hidden = true;
  layer.innerHTML = `<section role="dialog" aria-modal="true" aria-labelledby="lb-echo-title" aria-describedby="lb-echo-text">
    <i class="ax-reg tl"></i><i class="ax-reg br"></i>${DIAL}
    <div><h2 id="lb-echo-title"></h2><p id="lb-echo-text"></p><button class="ax-btn" data-echo>知道了</button></div></section>`;
  root.append(layer);
  const title = layer.querySelector("h2"), text = layer.querySelector("p"), button = layer.querySelector("button");
  let told = "", turn = Math.floor(Math.random() * 12);

  return {
    get isOpen() { return !layer.hidden; },
    // left: { match, cores } or null. The same hunt is told of once to the same player.
    tell(player, left) {
      if (!left || told === `${player}:${left.match}`) return;
      told = `${player}:${left.match}`;
      const said = echoFor(left.cores, turn++);
      title.textContent = said.title;
      text.textContent = said.text;
      layer.dataset.back = left.cores > 0 ? "1" : "";
      layer.hidden = false;
      button.focus({ preventScroll: true });
    },
    close() {
      if (layer.hidden) return;
      layer.hidden = true;
      closed();
    },
  };
}
