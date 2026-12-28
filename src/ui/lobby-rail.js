// The lobby's left rail: two columns of colour strips set half a strip apart, a box of square
// system keys at the head of the second column, a plate with the room's mode at its foot and the
// SYS handle under both. After the sidebar of "Marathon Skin for DeepSeek Harness" (sidebar-next,
// chrome.css: MIT, licenses/marathon-skin-MIT.txt), in this game's colours and words.
// Markup only: src/ui/prep.js says what is open and listens to the clicks.
const ICON = {
  room: '<path d="M4 7h10M18 7h2M4 12h3M11 12h9M4 17h12M20 17h0"/><circle cx="16" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="18" cy="17" r="2"/>',
  operator: '<circle cx="12" cy="7" r="3.2"/><path d="M5 21v-3.5A4.5 4.5 0 0 1 9.5 13h5a4.5 4.5 0 0 1 4.5 4.5V21"/>',
  teams: '<path d="M3 5h7v14H3zM14 5h7v14h-7zM12 3v18"/>',
  kit: '<path d="M2 10h14l2-2h4v4h-3l-2 3h-5l-1 4H7l1-4H2z"/>',
  brief: '<path d="M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7"/>',
  settings: '<path d="M5 3v7M5 14v7M12 3v3M12 10v11M19 3v11M19 18v3"/><path d="M3 10h4v4H3zM10 6h4v4h-4zM17 14h4v4h-4z"/>',
  controls: '<path d="M2 6h20v12H2zM6 10h1M10 10h1M14 10h1M18 10h0M7 14h10"/>',
  identity: '<path d="M3 5h18v14H3zM13 10h5M13 14h5"/><circle cx="8" cy="10.5" r="1.8"/><path d="M5 16c.4-1.7 1.5-2.3 3-2.3s2.6.6 3 2.3"/>',
  full: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>',
  bounty: '<path d="M12 2l8 5v10l-8 5-8-5V7z"/><path d="M12 7l4 5-4 5-4-5z"/>',
  skirmish: '<path d="M7 3v18M17 3v18M7 6h10M7 11h10M7 16h10"/>',
};
export const railIcon = (id) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[id]}</svg>`;

// Destinations, in the order of their numbers and of the keys 1-5.
export const STRIPS = [
  { id: "room", name: "房间设置", code: "ROOM" },
  { id: "operator", name: "角色选择", code: "OPERATOR" },
  { id: "teams", name: "阵营管理", code: "TEAMS" },
  { id: "kit", name: "武器配置", code: "KIT" },
  { id: "brief", name: "任务简报", code: "BRIEF" },
];
// System popovers: the box of keys and the drawer.
export const SYSTEM = [
  { id: "settings", name: "设置", code: "SETTINGS" },
  { id: "controls", name: "操作", code: "CONTROLS" },
  { id: "identity", name: "身份", code: "IDENTITY" },
];

// open: the id of the popover that is open, or null. colours: id -> CSS colour. data: id -> the
// little reading on the strip. mode: { id, short, name }. people: [{ ready }], seats: how many fit.
export function railHTML({ open, colours, scarlet, data, mode, people, seats, fullscreen, supplies = false }) {
  const label = fullscreen === "on" ? "退出全屏" : "进入全屏";
  const expanded = (id) => `aria-expanded="${open === id}" aria-controls="lb-fly-${id}"`;
  const strip = (entry, index) => `<button class="lb-strip s${index + 1}${open === entry.id ? " on" : ""}${scarlet === entry.id ? " scarlet" : ""}" data-nav="${entry.id}" style="--c:${colours[entry.id]}" ${expanded(entry.id)} title="${entry.name}（${index + 1}）"><s class="lb-ink"></s>
      <i class="lb-strip-n">0${index + 1}</i>${railIcon(entry.id)}<em>${data[entry.id]}</em><b>${entry.name}</b></button>`;
  const key = (entry) => `<button class="lb-key${open === entry.id ? " on" : ""}" data-nav="${entry.id}" ${expanded(entry.id)} aria-label="${entry.name}" title="${entry.name}">${railIcon(entry.id)}</button>`;
  return `
    <div class="lb-brand"><b>LKDN</b><span>封锁区</span></div>
    <div class="lb-strips">
      ${STRIPS.map((entry, i) => strip(supplies && entry.id === "kit" ? { ...entry, name: "出击补给" } : entry, i)).join("")}
      <div class="lb-cmd" role="group" aria-label="系统">${SYSTEM.map(key).join("")}${fullscreen ? `<button class="lb-key" data-act="fullscreen" aria-label="${label}" title="${label}">${railIcon("full")}</button>` : ""}</div>
      <button class="lb-mode" data-nav="room" data-from="mode" title="当前模式：${mode.name}">${railIcon(mode.id)}<b>${mode.short}</b></button>
    </div>
    <button class="lb-sys${open === "sys" ? " on" : ""}" data-nav="sys" ${expanded("sys")} title="系统抽屉（Esc）"><b>SYS</b><s class="lb-grip"></s>
      <span class="lb-meter" title="已准备 ${people.filter((entry) => entry.ready).length} / ${people.length}">${Array.from({ length: seats }, (_, index) => `<u class="${people[index] ? (people[index].ready ? "ready" : "wait") : ""}"></u>`).join("")}</span>
      <s class="lb-chev"></s></button>`;
}
