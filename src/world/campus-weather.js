import * as THREE from "../vendor/three-r180.js";
import { createWeather } from "../campus-weather/weather.js";
import { createRoomSun } from "../campus-weather/room-sun.js";
import { isGlassName } from "../campus-weather/material-kinds.js";
import { INTERIOR_ROOMS } from "./interior-rooms.js";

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
  const roomSun = createRoomSun({
    THREE,
    renderer: render.renderer,
    rooms: INTERIOR_ROOMS,
    direction: context.campusLighting.dir,
    size: quality === "low" ? [2048, 1024] : [4096, 2048],
  });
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
  const roomSunStats = roomSun.render(
    context.level.root,
    (m) => !m.transparent && m.userData.weatherProfile !== "decal" && !isGlassName(m.name || ""),
  );
  const removePass = render.addPrePass((renderer, scene, camera, frame) => {
    if (disposed || !reflections) return;
    // The mirror stands on the street, or on the bunker's polished floor while the camera is down there.
    const hall = context.level.visibility?.inHall ? context.level.hallFloor : null;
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
  console.info("[campus] rain", materialStats, "room sun", roomSunStats);
  return {
    root: null,
    rain: weather,
    roomSun,
    sea: null,
    apron: null,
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
      roomSun.dispose();
    },
  };
}
