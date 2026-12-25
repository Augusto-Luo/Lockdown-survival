// How the renderer sorts the campus's materials by name. One list for the weather shader
// (weather.js), the shadow pass (campus-level.js) and the map diet (scripts/diet-map.mjs), which may
// only merge materials that every one of these treats alike.
export const isGroundName = (name) =>
  /^WET_|asphalt|沥青|道路|步道|地面|road|path|pavement/i.test(name || "");
export const isLeafName = (name) =>
  /LEAF_|leaf|leaves|foliage|树叶/i.test(name || "");
export const isGlassName = (name) => /GLASS_|glass|玻璃/i.test(name || "");
export const isPaintedFacadeName = (name) =>
  /酸性绿|酸性橙|钴蓝/.test(name || "");
// wet ground, foliage and glass cast no shadow
export const castsNoShadowName = (name) =>
  /^(WET_|LEAF_|GLASS_)/i.test(name || "");
// equal for two names exactly when all of the above agree on them
export const materialKind = (name) =>
  [
    isGroundName(name),
    isLeafName(name),
    isGlassName(name),
    isPaintedFacadeName(name),
    castsNoShadowName(name),
  ].join();
