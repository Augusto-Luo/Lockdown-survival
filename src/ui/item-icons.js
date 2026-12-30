// Shared stencil silhouettes. Small enough for the combat HUD, with negative
// space for details so the same artwork works on light and dark selections.
import { weaponIcon, WEAPON_ICON_IDS } from "./weapon-icons.js";
import { coreTitle, ITEMS } from "../raid/items.js";

function vest(grade) {
  const bars = Array.from({ length: grade }, (_, i) => `M${21 - grade * 3 + i * 6} 17h4v9h-4z`).join("");
  return `<path d="M5 5l8-3v4l4 4h6l4-4V2l8 3v8l3 5v11l-4 6H6l-4-6V18l3-5z M8 14h24v15H8z"/><path d="M10 16h20v12H10z ${bars}"/>`;
}

// A time core: a cut crystal in a ring that is broken once for every beat of its title, with a solid
// mark standing in each break. The only glyph with a colour of its own: the colour is whose it is.
function core({ colour, beats }) {
  const spot = (radius, turn) => {
    const a = turn * Math.PI * 2;
    return `${(20 + radius * Math.sin(a)).toFixed(2)} ${(20 - radius * Math.cos(a)).toFixed(2)}`;
  };
  const gap = 0.058;
  let ring = "", marks = "";
  for (let i = 0; i < beats; i++) {
    const from = i / beats + gap, to = (i + 1) / beats - gap, wide = to - from > 0.5 ? 1 : 0;
    ring += `M${spot(18, from)}A18 18 0 ${wide} 1 ${spot(18, to)}L${spot(15, to)}A15 15 0 ${wide} 0 ${spot(15, from)}z`;
    marks += `M${spot(20, i / beats - 0.024)}L${spot(20, i / beats + 0.024)}L${spot(12.6, i / beats + 0.03)}L${spot(12.6, i / beats - 0.03)}z`;
  }
  return `<g fill="#${colour.toString(16).padStart(6, "0")}"><path opacity=".62" d="${ring}"/><path d="${marks}"/>
    <path d="M20 9l6.5 8v6L20 31l-6.5-8v-6z M20 12.6l-3.6 4.7 3.6 1.7z M21.4 20.6v6.2l2.8-3.7v-3.7z"/></g>`;
}

const artwork = {
  vest_1: vest(1),
  vest_2: vest(2),
  vest_3: vest(3),
  bandage: `<g transform="rotate(-45 20 20)">
    <path d="M1 15l4-4h30l4 4v10l-4 4H5l-4-4z M12 13h16v14H12z M5 15h3v3H5z M5 22h3v3H5z M32 15h3v3h-3z M32 22h3v3h-3z"/>
    <path d="M14 15h12v10H14z" opacity=".62"/></g>`,
  medkit: `<path d="M11 4h18v6h5l4 4v18l-4 4H6l-4-4V14l4-4h5z M15 7v3h10V7z M17 15v5h-5v6h5v5h6v-5h5v-6h-5v-5z M6 15v16h2V15z M32 15v16h2V15z"/>`,
  armor_kit: `<path d="M2 5l16-3 16 3v11l-8 12-8 6-8-6-8-12z M15 8v5h-5v5h5v5h6v-5h5v-5h-5V8z"/><path opacity=".6" d="M37 12v10l-8 11-7 5-3-2 9-7 8-13z"/>`,
  ammo_light: `<path d="M4 13l2-4h5l2 4v3H4z M16 13l2-4h5l2 4v3h-9z M28 13l2-4h5l2 4v3h-9z" opacity=".7"/>
    <path d="M4 18h9v12H4z M16 18h9v12h-9z M28 18h9v12h-9z M4 32h9v3H4z M16 32h9v3h-9z M28 32h9v3h-9z"/>`,
  ammo_heavy: `<path d="M9 11l3-10h1l3 10z M24 11l3-10h1l3 10z" opacity=".7"/>
    <path d="M9 13h7l2 5v14H7V18z M24 13h7l2 5v14H22V18z M7 34h11v4H7z M22 34h11v4H22z"/>`,
  frag: `<path d="M17 13.4a12.8 12.8 0 1 0 0 25.6a12.8 12.8 0 1 0 0-25.6z M8 22h9v2.2H8z M8 26.4h6v2.2H8z M12.6 7.6h9v4.2h-9z"/>
    <path d="M12.6 2h12.2L34.6 17.6a15.6 15.6 0 0 1-2.4 17l-2.4-1.9a12.6 12.6 0 0 0 2-13.6L23.2 5.4H12.6z M6.4 3.4a5 5 0 1 0 0 10a5 5 0 1 0 0-10z M6.4 5.8a2.6 2.6 0 1 1 0 5.2a2.6 2.6 0 1 1 0-5.2z"/>`,
  flashbang: `<path d="M12 4l4-3h11l10 13-3 2-9-11h-3v3H12z M7 10h22v4H7z M7 33h22v5H7z"/>
    <path d="M9 16h18v15H9z M12 18h4v4h-4z M20 18h4v4h-4z M12 25h4v4h-4z M20 25h4v4h-4z"/>`,
};

export function itemIcon(id) {
  if (WEAPON_ICON_IDS.includes(id)) return weaponIcon(id);
  const glyph = Object.hasOwn(artwork, id) ? artwork[id] : coreTitle(id) ? core(ITEMS[id]) : '<path d="M20 2l18 18-18 18L2 20z M20 12l8 8-8 8-8-8z"/>';
  return `<svg class="item-glyph" viewBox="0 0 40 40" aria-hidden="true"><g fill="currentColor" stroke="none" fill-rule="evenodd">${glyph}</g></svg>`;
}
