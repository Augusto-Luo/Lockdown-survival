import * as THREE from "../vendor/three-r180.js";
import { createWeather } from "../campus-weather/weather.js";
import { createRoomSun } from "../campus-weather/room-sun.js";
import { isDaylit, isGlassName } from "../campus-weather/material-kinds.js";
import { INTERIOR_ROOMS } from "./interior-rooms.js";
import { STATION_FLOOR, STATION_ROOMS, STATION_SHUT_ROOMS } from "./station-rooms.js";
import { bakeSkyReach, lampPatches } from "../render/sky-reach.js";

// The folded campus (tools/map/fold.py) stands as walls west and north of the area and leans over it
// from 22 m up. Taken at its word it would keep the low sun off the whole map, so it throws no shadow.
const NOT_FOLDED = "vAt.x > -123. && vAt.z > -198. && (vAt.y < 21. || (vAt.x > -80. && vAt.z > -165.))";
function bakeMapLight(context) {
  const { boundary, undergroundStadium, pack } = context.level.mapConfig;
  // (a pack of the map is lit in the whole map's frame, so its light falls the same)
  const points = [];
  for (const p of boundary) {
    const [x, z] = Array.isArray(p) ? p : [p.x, p.z];
    for (const y of [undergroundStadium || pack ? -16 : -2, 46]) points.push(new THREE.Vector3(x, y, z));
  }
  const { mapLight, renderer, sun } = context.render,
    { root } = context.level,
    blocks = (m) => !m.transparent && m.userData.weatherProfile !== "decal" && !isGlassName(m.name || "");
  const started = performance.now();
  const stats = mapLight.bake(root, { points, keeps: NOT_FOLDED, blocks });
  const xs = points.map((p) => p.x),
    zs = points.map((p) => p.z);
  // The lamps above ground: strips, panels, signals, screens. Panes that glow because the day is behind them are none.
  const lamps = lampPatches(root, (m, mesh) =>
    !mesh.name.startsWith("playh") && m.emissive && (m.emissiveIntensity > 1.5 || /屏幕/.test(m.name)) && !isDaylit(m.name || "")
      ? m.emissive.toArray().map((c) => c * m.emissiveIntensity) : null);
  const reach = bakeSkyReach({
    renderer, root, blocks,
    keeps: (x, y, z) => x > -123 && z > -198 && (y < 21 || (x > -80 && z > -165)),
    keepsGLSL: NOT_FOLDED,
    area: { minX: Math.min(...xs) - 4, maxX: Math.max(...xs) + 4, minZ: Math.min(...zs) - 4, maxZ: Math.max(...zs) + 4 },
    sun: context.campusLighting.dir,
    sunColor: sun.color.toArray().map((c) => c * sun.intensity),
    isOpen: insideRoom,
    lamps,
  });
  mapLight.setSky(reach);
  mapLight.setUnlit(context.level.stationSealed ? STATION_SHUT_ROOMS : STATION_ROOMS);
  return { ...stats, patches: reach.patches, lamps: lamps.length, grid: reach.grid.join("x"), ms: Math.round(performance.now() - started) };
}

// The listed rooms were lit by eye under the whole sky: they keep it.
function insideRoom(x, y, z) {
  return INTERIOR_ROOMS.some((room) => {
    if (y < room.y[0] || y > room.y[1]) return false;
    const n = Math.hypot(...room.along),
      ax = room.along[0] / n,
      az = room.along[1] / n,
      dx = x - room.at[0],
      dz = z - room.at[1];
    const u = dx * ax + dz * az,
      v = dz * ax - dx * az;
    return u > room.x[0] && u < room.x[1] && v > room.z[0] && v < room.z[1];
  });
}

export async function createCampusWeather(context) {
  const render = context.render;
  const tier = () =>
    context.quality.name === "low"
      ? "low"
      : context.quality.name === "medium"
        ? "balanced"
        : "high";
  let quality = tier(),
    disposed = false,
    reflections = true;
  const roomSun = createRoomSun({ THREE, rooms: INTERIOR_ROOMS });
  const weather = createWeather({
    THREE,
    renderer: render.renderer,
    scene: context.scene,
    camera: render.camera,
    sun: render.sun,
    sky: render.sky,
    shelters: context.level.mapConfig.shelters,
    roomSun,
    quality,
  });
  const materialStats = weather.applyMaterials(context.level.root);
  context.level.sealStation(context.level.pack !== "campus"); // a pack is cut for a match with the gates shut
  const mapLightStats = bakeMapLight(context);
  const removePass = render.addPrePass((renderer, scene, camera, frame) => {
    if (disposed || !reflections) return;
    // The mirror stands on the street, or on a polished floor while the camera is over it: the bunker's,
    // the research station's.
    const { inHall, station } = context.level.visibility || {},
      hall = inHall ? context.level.hallFloor : station === "arm" || station === "hub" ? STATION_FLOOR : null;
    if (hall != null) weather.setReflectionPlane(hall, true);
    else weather.setReflectionPlane();
    {
      weather.renderReflection(renderer, scene, camera, {
        width: render.resolution.x,
        height: render.resolution.y,
        defer: !!frame?.shadowFrame,
      });
    }
  });
  console.info("[campus] rain", materialStats, "map light", mapLightStats);
  return {
    root: null,
    rain: weather,
    roomSun,
    sea: null,
    apron: null,
    // The light of day over the map once more: something that lets it in has been shut or opened.
    relight() {
      const stats = bakeMapLight(context);
      console.info("[campus] light again", stats);
      return stats;
    },
    setRain: (value) => weather.setRainy(value),
    setReflections(value) {
      reflections = Boolean(value);
      weather.setReflections(reflections);
    },
    wetnessAt: weather.wetnessAt,
    isPuddle: (x, z) => {
      const field = weather.groundAt(x, z);
      return Boolean(
        field?.valid && field.exposure > 0.15 && weather.wetnessAt(x, z) > 0.25,
      );
    },
    puddleDepth: (x, z) => weather.wetnessAt(x, z) * 0.012,
    seaHeight: () => -Infinity,
    groundAt: (x, z, maxY = Infinity) =>
      context.physics.groundHeight(x, z, maxY),
    get rainLevel() {
      return weather.rainStrength;
    },
    get reflectionStats() {
      return weather.reflectionStats();
    },
    get shelterCount() {
      return weather.shelterCount;
    },
    update(dt) {
      const next = tier();
      if (quality !== next) {
        quality = next;
        weather.setQuality(quality);
      }
      weather.update(dt, context.time?.t, render.camera.position);
    },
    clear() {},
    dispose() {
      disposed = true;
      removePass?.();
      weather.dispose();
    },
  };
}
