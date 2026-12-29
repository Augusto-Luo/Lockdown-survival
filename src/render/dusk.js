// The day grows late over a match: from the low sun it opens under (0) to the blue hour (1).
//
// The sun goes down behind the map and its light with it, the sky turns, and what is left is cold and
// comes from overhead. Out in the open that is enough to see by. Under a deck, or in a room no window
// lights, next to nothing arrives: there a torch or a lamp is needed.
//
// Nothing is baked anew. The map's shadows and the grid of how much sky reaches each place
// (map-light.js, sky-reach.js) stay as they are; the sun leaves the first alone, and the second is
// taken at its word instead of being held up by a floor. The sky's light on things is a mix of two
// environments made while the level loads, one small picture drawn when the hour has moved.
// The hall under the yard has a light of its own and is left out of all this.
import {
  CubeUVReflectionMapping,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoBlending,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  WebGLRenderTarget,
} from "../vendor/three-r180.js";
import { isDaylit } from "../campus-weather/material-kinds.js";
import { DUSK_SKY, Vy as captureSky } from "./sky.js";

const DEG = Math.PI / 180;
const STEP = 1 / 400; // how far the hour moves before anything is touched
const JUMP = 0.2; // a change larger than this is another match, not a clock put right
const EASE = 0.04; // a second: how fast a smaller one is caught up with
const DOWN = 0.8; // seconds to change over between the yard's light and the hall's

// Everything by the hour, as [hour, value] corners. At 0 every one of them is the day as it was.
const CURVES = {
  sun: [[0, 1], [0.2, 0.74], [0.35, 0.5], [0.5, 0.2], [0.62, 0]], // share of its light
  ember: [[0, 0], [0.35, 0.55], [0.55, 1]], // how far its colour has gone to red
  height: [[0, 0], [0.35, 0.58], [0.62, 1], [1, 1.35]], // of the way down to the horizon
  sky: [[0, 0], [0.2, 0.12], [0.35, 0.3], [0.55, 0.58], [0.75, 0.82], [1, 1]], // toward the blue hour's
  dayLight: [[0, 1], [0.35, 0.62], [0.55, 0.38], [0.75, 0.16], [1, 0]], // the two skies' light on things
  duskLight: [[0, 0], [0.35, 0.24], [0.55, 0.52], [0.75, 0.8], [1, 1]],
  floor: [[0, 0.15], [0.35, 0.09], [0.7, 0.035], [1, 0.008]], // what the darkest corner keeps of the sky
  mirror: [[0, 0.8], [0.5, 0.92], [1, 0.98]], // how much reflections go by what reaches the place
  true: [[0, 0], [0.35, 0.45], [0.8, 1]], // rooms lit by eye go over to what their windows let in
  under: [[0, 1], [0.35, 0.65], [0.7, 0.25], [1, 0.1]], // shafts and corridors below the yard
  lamps: [[0, 0], [0.25, 0], [0.55, 0.5], [0.8, 1]], // what the map's lamps throw on things
  panes: [[0, 1], [0.35, 0.62], [0.7, 0.28], [1, 0.12]], // what glows by daylight: skylights, red walls
  room: [[0, 1], [0.35, 0.5], [0.7, 0.2], [1, 0.075]], // daylight in at windows
  fog: [[0, 1], [0.5, 1.15], [1, 1.45]],
  eye: [[0, 2], [0.35, 1.45], [0.7, 1.38], [1, 1.35]], // the most the eye makes up for the dark
  lift: [[0, 1], [0.5, 0.8], [1, 0.45]],
  air: [[0, 1], [0.5, 0.6], [1, 0.3]],
};
const DUSK_LIGHT = 1.9; // the blue sky's strength on things, against how it looks
const LAMPS = 6; // how strong the lamps' light is, against how bright they look
const ROOM_FILL = 0.8; // what stands in at dusk for each listed room's own `fill`
const EMBER = [1, 0.36, 0.13];
const COLD = [0.62, 0.86, 1.32]; // the tint of late light in at a window, and of the air

function along(curve, k) {
  let [x0, y0] = curve[0];
  for (const [x1, y1] of curve) {
    if (k <= x1) return x1 === x0 ? y1 : y0 + ((y1 - y0) * (k - x0)) / (x1 - x0);
    [x0, y0] = [x1, y1];
  }
  return y0;
}

// All of it at hour k. Pure.
export function lightAt(k) {
  const at = Math.max(0, Math.min(1, k)),
    out = {};
  for (const name in CURVES) out[name] = along(CURVES[name], at);
  return out;
}

export function createDusk(context) {
  const { render, scene, campusLighting: lighting } = context,
    { renderer, sun, sky, mapLight, tune } = render,
    { rain: weather, roomSun } = context.ground,
    { day, fog } = weather,
    reach = mapLight.uniforms,
    rooms = roomSun.uniforms;
  const noon = {
    sun: sun.color.toArray(),
    tint: rooms.cwDayTint.value.toArray(),
    height: Math.asin(lighting.disc.y),
    flat: Math.hypot(lighting.disc.x, lighting.disc.z),
    disc: lighting.disc.clone(),
    bounce: reach.slSkyTune.value.y,
  };
  const panes = new Map(); // material -> its glow by day
  context.level.root.traverse((mesh) => {
    for (const material of mesh.isMesh ? [mesh.material].flat() : [])
      if (material.emissiveIntensity > 0 && isDaylit(material.name)) panes.set(material, material.emissiveIntensity);
  });
  let smoke = null;

  // ---- the sky's light on things ----
  // Both environments are filtered the same way, and filtering is a sum: a mix of the two is the
  // filtered mix of the skies.
  const early = render.env;
  lighting.dusk.value = 1;
  lighting.disc.y = -1; // no glow of the sun in it
  const lateTarget = captureSky(renderer, { material: sky.material, geometry: sky.geometry });
  lighting.dusk.value = 0;
  lighting.disc.copy(noon.disc);
  const { width, height } = early.image;
  const env = new WebGLRenderTarget(width, height, {
    type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter,
    generateMipmaps: false, depthBuffer: false, colorSpace: early.colorSpace,
  });
  env.texture.mapping = CubeUVReflectionMapping;
  env.texture.name = "sky by the hour";
  const mix = new ShaderMaterial({
    uniforms: { tEarly: { value: early }, tLate: { value: lateTarget.texture }, uEarly: { value: 1 }, uLate: { value: 0 } },
    vertexShader: "void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }",
    fragmentShader: `uniform sampler2D tEarly, tLate; uniform float uEarly, uLate;
      void main() { ivec2 p = ivec2( gl_FragCoord.xy ); gl_FragColor = texelFetch( tEarly, p, 0 ) * uEarly; if ( uLate > 0.0 ) gl_FragColor.rgb += texelFetch( tLate, p, 0 ).rgb * uLate; }`,
    blending: NoBlending, depthTest: false, depthWrite: false, toneMapped: false,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), mix),
    stage = new Scene(),
    eye = new OrthographicCamera();
  quad.frustumCulled = false;
  stage.add(quad);
  function mixSky(a, b) {
    const before = renderer.getRenderTarget(),
      { autoClear } = renderer,
      shadows = renderer.shadowMap.needsUpdate;
    mix.uniforms.uEarly.value = a;
    mix.uniforms.uLate.value = b;
    renderer.shadowMap.needsUpdate = false;
    renderer.autoClear = false;
    renderer.setRenderTarget(env);
    renderer.render(stage, eye);
    renderer.setRenderTarget(before);
    renderer.autoClear = autoClear;
    renderer.shadowMap.needsUpdate = shadows;
  }

  let wanted = 0,
    level = 0,
    below = 0, // 1: the camera is down in the hall
    drawn = -1, // the hour the map is lit for
    seen = -1, // and the one the camera's share (sun, air, eye) is set for
    dayOf = -1,
    under = false;

  // What the map is lit with. In the hall none of it is on screen.
  function light(k) {
    const now = lightAt(k);
    lighting.dusk.value = now.sky;
    // the sun is seen to go down; its shadows stay where they are and fade
    const h = noon.height * (1 - now.height),
      out = Math.cos(h) / noon.flat;
    if (k > 0) lighting.disc.set(noon.disc.x * out, Math.sin(h), noon.disc.z * out);
    else lighting.disc.copy(noon.disc);
    mixSky(now.dayLight, now.duskLight * DUSK_LIGHT);
    const { slSkyTune: reached, slSkyDusk: late } = reach;
    reached.value.x = now.floor;
    reached.value.y = noon.bounce * now.sun;
    reached.value.z = now.mirror;
    late.value.x = now.true;
    late.value.z = now.lamps * LAMPS;
    for (const [material, was] of panes) material.emissiveIntensity = was * now.panes;
    rooms.cwDayDusk.value.set(now.true, ROOM_FILL);
    rooms.cwDayTint.value.fromArray(noon.tint.map((c, i) => c * now.room * (1 + (COLD[i] - 1) * now.sky)));
  }

  // What goes by where the camera is: the hall gives it back as it was.
  function look(k, inHall) {
    const now = lightAt(k),
      sunlit = inHall ? lightAt(0) : lightAt(level);
    sun.intensity = day.sun * sunlit.sun;
    sun.color.fromArray(noon.sun.map((c, i) => c + (EMBER[i] - c) * sunlit.ember));
    fog.density = day.density * now.fog;
    fog.color.copy(day.color);
    const far = DUSK_SKY.horizon;
    if (now.sky > 0) for (const [i, c] of ["r", "g", "b"].entries()) fog.color[c] += (far[i] * 0.8 - fog.color[c]) * now.sky;
    // from the hall no shaft is in sight, and whoever is in it stands in the hall's light
    reach.slSkyDusk.value.y = now.under;
    const { dusk } = tune;
    if (dusk) {
      dusk.exposure = k > 0 ? now.eye : 1e3;
      dusk.lift = now.lift;
      dusk.flare = now.sun;
      dusk.air = COLD.map((c) => now.air * (1 + (c - 1) * now.sky));
    }
    smoke ||= context.fx?.light && Object.entries(context.fx.light).map(([name, value]) => ({ name, value, noon: value.clone() }));
    for (const { name, value, noon: was } of smoke || []) {
      const share = name === "sun" ? now.sun : now.dayLight + now.duskLight * 0.16;
      value.copy(was).multiplyScalar(share);
      if (name !== "sun") value.set(value.x * (1 - 0.35 * now.sky), value.y, value.z * (1 + 0.3 * now.sky));
    }
  }

  const held = { tune: 0, under: 0, unlit: 0 };
  function putBack() {
    reach.slSkyTune.value.x = held.tune;
    reach.slSkyDusk.value.y = held.under;
    reach.slUnlitLo.value.w = held.unlit;
  }

  light(0);
  scene.environment = env.texture;
  drawn = 0;

  return {
    // 0 the match as it opens .. 1 the blue hour. Cheap: the work is done by the next frame, if any.
    set(k) {
      wanted = Math.max(0, Math.min(1, +k || 0));
      if (!wanted || Math.abs(wanted - level) > JUMP) level = wanted;
    },
    get level() {
      return level;
    },
    // Called by the renderer before each frame. A clock put right by a little is caught up with slowly.
    frame(dt, inHall) {
      if (level !== wanted) level += Math.max(-EASE * dt, Math.min(EASE * dt, wanted - level));
      if (Math.abs(level - drawn) >= STEP || (level !== drawn && (!level || level === wanted))) light((drawn = level));
      const going = inHall ? 1 : 0;
      if (below !== going) below = Math.abs(going - below) <= dt / DOWN ? going : below + Math.sign(going - below) * (dt / DOWN);
      const hour = level * (1 - below);
      if (hour === seen && dayOf === day.changed && under === inHall) return;
      seen = hour;
      dayOf = day.changed;
      under = inHall;
      look(hour, inHall);
    },
    // The gun and the hands, for the pass that draws them: no lamp of the scene reaches those, so in the
    // dark they get a little of the sky back, and more behind a lit torch. Returns what undoes it.
    inHand() {
      const gloom = context.level?.visibility?.gloom || 0,
        dark = Math.max(level, gloom);
      if (!dark || under) return undefined;
      const least = (context.player?.torch ? 0.3 : 0.05) * dark,
        { slSkyTune: reached, slSkyDusk: late, slUnlitLo: unlit } = reach;
      held.tune = reached.value.x;
      held.under = late.value.y;
      held.unlit = unlit.value.w;
      reached.value.x = Math.max(held.tune, least);
      late.value.y = Math.max(held.under, least);
      unlit.value.w = Math.max(held.unlit, least);
      return putBack;
    },
    dispose() {
      light(0);
      scene.environment = early;
      for (const thing of [env, lateTarget, mix, quad.geometry]) thing.dispose();
    },
  };
}
