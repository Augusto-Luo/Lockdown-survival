// Keep the sector centres and order in lockstep with wheelSector.
import { WHEEL_ITEMS } from "./item-wheel.js";
import { itemDef } from "./items.js";
import { itemIcon } from "../ui/item-icons.js";

const step = Math.PI * 2 / WHEEL_ITEMS.length;
const point = (radius, angle) => [radius * Math.sin(angle), -radius * Math.cos(angle)].map((n) => +n.toFixed(2));

function sector(id, index) {
  const centre = index * step, edge = step / 2 - 0.017;
  const a = centre - edge, b = centre + edge;
  const arc = (radius) => `M${point(radius, a)}A${radius} ${radius} 0 0 1 ${point(radius, b)}`;
  const [x, y] = point(130, centre);
  return `<g class="r-wheel-item" data-id="${id}">
    <path class="r-wheel-face" d="${arc(179)}L${point(81, b)}A81 81 0 0 0 ${point(81, a)}Z"/>
    <path class="r-wheel-track" d="${arc(184)}"/>
    <g transform="translate(${x} ${y})">
      <g transform="translate(-38 -29) scale(0.1)">${itemIcon(id)}</g>
      <text class="r-wheel-count" x="22" y="6"></text>
      <text class="r-wheel-name" y="27">${itemDef(id).name}</text>
      <g class="r-wheel-pin" transform="translate(${x < 0 ? -54 : 37} -28)">
        <rect width="16" height="14"/><text x="8" y="11">4</text>
      </g>
    </g>
  </g>`;
}

export function wheelMarkup() {
  return `<div class="r-wheel" hidden aria-hidden="true">
    <svg viewBox="-200 -200 400 400" text-anchor="middle">
      <circle r="187" fill="#0b0c0d" fill-opacity=".34"/>
      <circle r="191" fill="none" stroke="white" opacity=".7" stroke-width="4" stroke-dasharray="1 9" pathLength="1200"/>
      <circle r="74" fill="#111213" fill-opacity=".79" stroke="#646763"/>
      ${WHEEL_ITEMS.map(sector).join("")}
      <path class="r-wheel-hand" d="M-9 -69H9L0 -81Z"/>
      <text class="r-wheel-fx" y="-23"></text>
      <text class="r-wheel-title" y="5"></text>
      <text class="r-wheel-help" y="29"></text>
    </svg>
  </div>`;
}

export function createWheelView(el) {
  const items = [...el.querySelectorAll(".r-wheel-item")].map((node) => ({
    node, id: node.dataset.id, count: node.querySelector(".r-wheel-count"), shown: -1,
  }));
  const hand = el.querySelector(".r-wheel-hand");
  let focus = null;
  return function render(wheel, quickId) {
    if (!wheel) {
      if (!el.hidden) el.hidden = true;
      focus = null;
      return;
    }
    el.hidden = false;
    const id = wheel.hover || quickId, def = itemDef(id);
    const missing = wheel.hover && !wheel.counts[id];
    const key = [wheel.hover, quickId, missing].join("/");
    for (const item of items) {
      const n = wheel.counts[item.id] || 0;
      if (n !== item.shown) {
        item.shown = n;
        item.count.textContent = String(n).padStart(2, "0");
        item.node.classList.toggle("empty", !n);
      }
      if (focus !== key) {
        item.node.classList.toggle("hover", item.id === wheel.hover);
        item.node.classList.toggle("current", item.id === quickId);
      }
    }
    if (focus !== key) {
      focus = key;
      el.classList.toggle("aim", Boolean(wheel.hover));
      el.classList.toggle("missing", Boolean(missing));
      el.querySelector(".r-wheel-title").textContent = def?.name || "选择补给";
      el.querySelector(".r-wheel-fx").textContent = def ? `+${def.heal || def.repair} ${def.heal ? "生命" : "耐久"} / ${def.useTime}s` : "";
      el.querySelector(".r-wheel-help").textContent = missing ? "已耗尽" : wheel.hover ? "松开 4 选定" : "移动鼠标选择";
    }
    const { x, y } = wheel.pointer;
    hand.setAttribute("transform", `rotate(${Math.atan2(x, -y) * 180 / Math.PI})`);
  };
}
