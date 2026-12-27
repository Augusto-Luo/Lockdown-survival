// A live readout of where the player stands: X / Y / Z in map metres and the heading, on the
// line under the minimap's place name, where nothing else of the HUD is. It is for naming places
// and reporting them ("the floor at X 212 Z -48 is uneven").
//
// The whole feature is this file: its own element, its own styles, its own key. It is mounted by
// one call in src/app/runtime.js; delete that call and this file and nothing else notices.
// F4 hides and shows it.

const POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const KEY = "F4";

// The player's yaw grows to the left; a compass heading grows clockwise from north (-Z), as the
// HUD's compass strip reads it (src/ui/hud.js).
export function headingOf(yaw = 0) {
  const degrees = (((-yaw * 180) / Math.PI) % 360 + 360) % 360;
  const whole = Math.round(degrees) % 360;
  return { degrees: whole, point: POINTS[Math.round(whole / 45) % 8] };
}

export function coordsText(pos, yaw) {
  const n = (value) => (Math.abs(value) < 0.05 ? 0 : value).toFixed(1);
  const { degrees, point } = headingOf(yaw);
  return `X ${n(pos.x)}  Y ${n(pos.y)}  Z ${n(pos.z)}  ·  ${String(degrees).padStart(3, "0")}° ${point}`;
}

const STYLE = `
.cx-coords { position: relative; z-index: 2; justify-self: start; width: max-content; margin-top: -3px; padding: 2px 6px 1px;
  font: 600 10px/1.4 var(--ax-mono, ui-monospace, monospace); letter-spacing: 0.06em; white-space: pre; font-variant-numeric: tabular-nums;
  color: #ecece8; background: rgba(11, 12, 13, 0.62); box-shadow: 0 0 0 1px rgba(236, 236, 232, 0.14); pointer-events: none; }
.cx-coords[hidden] { display: none; }
.cx-coords.cx-loose { position: absolute; left: 18px; top: 300px; z-index: 3; }
#ui:has(.inv-panel:not([hidden])) .cx-coords, #ui:has(.bh-big:not([hidden])) .cx-coords { visibility: hidden; }
`;

// context: { player: { pos, yaw }, game?: { state } }. Returns { element, toggle, dispose }.
export function mountCoords(context, { every = 100 } = {}) {
  if (typeof document === "undefined") return null;
  const style = document.createElement("style");
  style.textContent = STYLE;
  document.head.append(style);
  const element = document.createElement("div");
  element.className = "cx-coords";
  element.setAttribute("aria-hidden", "true");
  // Under the place name when the match HUD is there (it then shows and hides with the HUD);
  // otherwise at about the same spot on its own.
  const place = () => {
    const anchor = document.querySelector(".bh-loc");
    if (anchor && element.previousElementSibling !== anchor) {
      anchor.after(element);
      element.classList.remove("cx-loose");
    } else if (!anchor && !element.isConnected) {
      (document.getElementById("ui") || document.body).append(element);
      element.classList.add("cx-loose");
    }
  };
  let shown = "";
  const tick = () => {
    place();
    const player = context.player;
    const live = !element.hidden && player?.pos && (!context.game || context.game.state === "playing");
    if (!live) return;
    const text = coordsText(player.pos, player.yaw);
    if (text !== shown) element.textContent = shown = text;
  };
  const onKey = (event) => {
    if (event.code !== KEY || event.repeat) return;
    event.preventDefault();
    element.hidden = !element.hidden;
    tick();
  };
  window.addEventListener("keydown", onKey);
  const timer = setInterval(tick, every);
  tick();
  return {
    element,
    toggle(on = element.hidden) { element.hidden = !on; tick(); },
    dispose() {
      clearInterval(timer);
      window.removeEventListener("keydown", onKey);
      element.remove();
      style.remove();
    },
  };
}
