// Location lookups over the art book's zones and sites (src/world/regions.js).
// Pure data and maths: safe to import from Node unit tests.
import { REGIONS } from "./regions.js";
import { bunkerRoomAt } from "./bunker-rooms.js";

function inPolygon(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [x1, z1] = poly[i], [x2, z2] = poly[j];
    if (z1 > z !== z2 > z && x < ((x2 - x1) * (z - z1)) / (z2 - z1) + x1) inside = !inside;
  }
  return inside;
}

const zoneBounds = REGIONS.zones.map((zone) => {
  const xs = zone.poly.map((p) => p[0]), zs = zone.poly.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
});

// The underground bunker lies below W1 and W2; anything well below street level there is "UG".
export function zoneAt(x, z, y = 0) {
  if (y < -2 && inPolygon(x, z, REGIONS.underground.corners)) return REGIONS.underground;
  for (let i = 0; i < REGIONS.zones.length; i++) {
    const b = zoneBounds[i];
    if (x < b[0] || z < b[1] || x > b[2] || z > b[3]) continue;
    if (inPolygon(x, z, REGIONS.zones[i].poly)) return REGIONS.zones[i];
  }
  return null;
}

export function nearestSite(x, z, range = 18) {
  let best = null, bestDistance = range * range;
  for (const site of REGIONS.sites) {
    const distance = (site.at[0] - x) ** 2 + (site.at[1] - z) ** 2;
    if (distance < bestDistance) {
      best = site;
      bestDistance = distance;
    }
  }
  return best;
}

// The eight shafts and the corridors at their feet stand outside the hall's outline. For a label
// they belong to the bunker once below the first landings (east -3.6 m, the west terrace -2.7 m);
// zoneAt keeps the hall's own outline, which the match rules use.
const SHAFT_MARGIN = 12,
  SHAFT_BELOW = -4.5;
const shaftOutline = REGIONS.underground.corners.map((corner, i, corners) => {
  const out = [corner[0], corner[1]];
  for (const other of [corners[(i + corners.length - 1) % corners.length], corners[(i + 1) % corners.length]]) {
    const dx = corner[0] - other[0], dz = corner[1] - other[1], length = Math.hypot(dx, dz) || 1;
    out[0] += (dx / length) * SHAFT_MARGIN;
    out[1] += (dz / length) * SHAFT_MARGIN;
  }
  return out;
});

// "E2 · 中继塔工地" near a pinned site, otherwise the zone name alone.
export function locationLabel(x, z, y = 0) {
  const zone = zoneAt(x, z, y);
  if (zone?.code !== "UG" && y < SHAFT_BELOW && inPolygon(x, z, shaftOutline))
    return `${REGIONS.underground.code} · ${REGIONS.underground.name} · 梯井`;
  if (!zone) return "";
  if (zone.code === "UG") {
    const room = bunkerRoomAt(x, z, y);
    return room ? `${zone.code} · ${zone.name} · ${room.name}` : `${zone.code} · ${zone.name}`;
  }
  const site = nearestSite(x, z);
  return site && site.zone === zone.code ? `${zone.code} · ${site.name}` : `${zone.code} · ${zone.name}`;
}
