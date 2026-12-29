// Scene, cameras, renderer lifecycle and render passes.
import {
  ACESFilmicToneMapping,
  BoxGeometry,
  CubeCamera,
  DepthTexture,
  DirectionalLight,
  Group,
  HalfFloatType,
  LinearFilter,
  Mesh,
  MeshStandardMaterial,
  NearestFilter,
  NoToneMapping,
  PCFShadowMap,
  PCFSoftShadowMap,
  PMREMGenerator,
  PerspectiveCamera,
  PointLight,
  SpotLight,
  RGBAFormat,
  SRGBColorSpace,
  Scene,
  SphereGeometry,
  UnsignedIntType,
  Vector2,
  Vector3,
  WebGLCubeRenderTarget,
  WebGLRenderTarget,
  WebGLRenderer,
  defineModuleExports,
} from "../vendor/three-r180.js";
import {
  PLAYER_DIMENSIONS,
  QUALITY_PRESETS,
  SUN_LIGHT,
  vf,
  zc,
} from "../core/config.js";
import {
  beveledBoxGeometry,
  boxGeometry,
  createMesh,
} from "../core/geometry.js";
import { Hy, Vy, createNoiseTexture } from "./sky.js";
import { Gy, Xy, Yy, followSun, installSoftShadows } from "./shadows.js";
import { createMapLight } from "./map-light.js";
import { skipDarkLights } from "./dark-lights.js";
import { renderTargetSize } from "./resolution.js";
import {
  POSTPROCESS_SHADER_MARKER,
  createPostprocessing,
} from "./postprocessing.js";

skipDarkLights();

var rendererShowcaseModule = {};

defineModuleExports(rendererShowcaseModule, {
  create: () => createRenderer,
  showcase: () => showcaseRenderer,
});

var Jy = 2;

var Ky = 1;
// How strongly the hall's probe lights what has no environment of its own (bodies, carried weapons,
// crates), as a share of the sky's strength on the surface. The hall is white and evenly lit: at
// half strength dark armour read as a silhouette against the wall panels.
var HALL_GAIN = 1;

async function createRenderer(context) {
  let e = context.params || {},
    t = document.getElementById("view"),
    n = new WebGLRenderer({
      canvas: t,
      antialias: !1,
      powerPreference: "high-performance",
      alpha: !1,
      depth: !0,
      stencil: !1,
    });
  ((n.outputColorSpace = SRGBColorSpace),
    (n.toneMapping = NoToneMapping),
    (n.toneMappingExposure = 1),
    (n.shadowMap.enabled = !0),
    (n.shadowMap.type = PCFShadowMap),
    (n.shadowMap.autoUpdate = !1),
    (n.autoClear = !1),
    (n.info.autoReset = !1),
    n.setClearColor(0, 1));
  let s = n.getContext(),
    o = {
      post: !1,
      shadow: !1,
      sky: !1,
      other: 0,
    };
  n.debug.onShaderError = (ie, F, X, ne) => {
    let re = "",
      $ = "";
    try {
      ((re = ie.getShaderSource(ne) || ""),
        ($ =
          (ie.getShaderInfoLog(ne) || "") +
          " " +
          (ie.getShaderInfoLog(X) || "") +
          " " +
          (ie.getProgramInfoLog(F) || "")));
    } catch {}
    let ue = "material";
    (re.includes(POSTPROCESS_SHADER_MARKER)
      ? ((o.post = !0),
        (ue = "post pass " + (re.match(/SALTLINE_POST (\S+)/) || [])[1]))
      : re.includes("SALTLINE_SKY")
        ? ((o.sky = !0), (ue = "sky"))
        : re.includes(Yy)
          ? ((o.shadow = !0), (ue = "material (soft shadow chunk active)"))
          : o.other++,
      console.error(
        `[render] shader error in ${ue}: ${$.trim().slice(0, 700)}`,
      ));
  };
  let r = new Scene(),
    a = new PerspectiveCamera(PLAYER_DIMENSIONS.fov, 16 / 9, 0.08, 900);
  (a.layers.set(vf), (a.rotation.order = "YXZ"), r.add(a));
  let l = new PerspectiveCamera(PLAYER_DIMENSIONS.viewFov, 16 / 9, 0.01, 10);
  l.layers.set(zc);
  let c = createNoiseTexture(),
    u = Hy(c);
  const campus = context.campus === true;
  const sunDirection = campus
    ? // 24 degrees up: lower, and the buildings' shadows close over nearly all of the ground
      new Vector3(-0.6758, 0.4067, -0.6148).normalize()
    : SUN_LIGHT.dir;
  if (campus) {
    const skyUniforms = u.material.uniforms;
    skyUniforms.uSunDir.value.copy(sunDirection);
    skyUniforms.uZen.value.setRGB(0.055, 0.105, 0.15);
    skyUniforms.uHor.value.setRGB(0.29, 0.35, 0.37);
    skyUniforms.uHorAway.value.setRGB(0.18, 0.24, 0.28);
    skyUniforms.uSunCol.value.setHex(0xffd2a1);
  }
  r.add(u.mesh);
  let h = new DirectionalLight(SUN_LIGHT.color, SUN_LIGHT.intensity);
  if (campus) {
    h.color.setHex(0xffd2a1);
    h.intensity = 4.8;
  }
  if (campus)
    context.campusLighting = {
      dir: sunDirection,
      color: h.color,
      zenith: u.material.uniforms.uZen.value,
      horizon: u.material.uniforms.uHor.value,
      horizonAway: u.material.uniforms.uHorAway.value,
      // these two change as a match grows late (dusk.js): where the sun is seen (its shadows stay
      // where they are and go), and how far the sky has gone toward the blue hour
      disc: u.material.uniforms.uSunDir.value,
      dusk: u.material.uniforms.uDusk,
    };
  ((h.name = "sun"), (h.castShadow = !0));
  // Campus: the map's own shadows are worked out once (map-light.js); the live map holds what moves,
  // around the camera, half as tall as it is wide since the sun is low.
  const mapLight = campus
    ? createMapLight({ renderer: n, direction: sunDirection, quality: context.quality.name })
    : null;
  let p = () =>
      Math.min(context.quality.shadow || 2048, n.capabilities.maxTextureSize),
    sizeShadow = () => h.shadow.mapSize.set(p(), campus ? p() / 2 : p());
  sizeShadow();
  let f = campus
    ? followSun(h, sunDirection)
    : Gy(
        h,
        new Vector3(-41, -0.2, -33),
        new Vector3(37, 32, 31),
        new Vector3(-41, -3, -64),
        new Vector3(72, 36, 34),
        sunDirection,
      );
  ((h.shadow.normalBias = 0.02),
    (h.shadow.bias = -12e-5),
    (h.shadow.radius = 1),
    (h.shadow.autoUpdate = !0),
    r.add(h, h.target));
  let d = !1;
  try {
    d = installSoftShadows(f, {
      taps: context.quality.name === "low" ? 10 : 16,
      searchTaps: 8,
      past: mapLight?.glsl,
    });
  } catch (ie) {
    console.warn("[render] soft shadows unavailable: " + ie);
  }
  let v = 6,
    g = [];
  for (let ie = 0; ie < v; ie++) {
    let F = new PointLight(16777215, 0, 12, 2);
    ((F.userData = {
      busy: !1,
      ttl: 0,
      dur: 0,
      peak: 0,
      persistent: !1,
    }),
      r.add(F),
      g.push(F));
  }
  // Two torches (src/raid/torches.js), dark until somebody switches one on. They are here from the
  // start because one more light in the scene is another program for every lit material.
  const torchLights = [0, 1].map((index) => {
    const torch = new SpotLight(0xfff0d6, 0, 42, 0.42, 0.65, 1.5);
    torch.name = `torch-${index}`;
    r.add(torch, torch.target);
    return torch;
  });
  let x = {
      flash(ie, F = 16763008, X = 30, ne = 10, re = 0.06) {
        let $ =
          g.find((ue) => !ue.userData.busy) ||
          g
            .filter((ue) => !ue.userData.persistent)
            .sort((ue, me) => ue.userData.ttl - me.userData.ttl)[0];
        $ &&
          ($.position.copy(ie),
          $.color.set(F),
          ($.distance = ne),
          ($.intensity = X),
          Object.assign($.userData, {
            busy: !0,
            ttl: re,
            dur: re,
            peak: X,
            persistent: !1,
          }));
      },
      acquire() {
        let ie = g.find((F) => !F.userData.busy);
        return ie
          ? ((ie.userData.busy = !0),
            (ie.userData.persistent = !0),
            (ie.intensity = 0),
            {
              light: ie,
              release() {
                ((ie.userData.busy = !1),
                  (ie.userData.persistent = !1),
                  (ie.intensity = 0));
              },
            })
          : null;
      },
      update(ie) {
        for (let F of g) {
          let X = F.userData;
          X.busy &&
            !X.persistent &&
            ((X.ttl -= ie),
            X.ttl <= 0
              ? ((X.busy = !1), (F.intensity = 0))
              : (F.intensity = X.peak * (X.ttl / X.dur)));
        }
      },
    },
    y = null;
  try {
    ((y = Vy(n, u)),
      (r.environment = y.texture),
      (r.environmentIntensity = campus ? 0.9 : Jy));
  } catch (ie) {
    console.error(
      "[render] environment capture failed: " + ((ie && ie.stack) || ie),
    );
  }
  let b = new DepthTexture(4, 4);
  ((b.type = UnsignedIntType), (b.minFilter = b.magFilter = NearestFilter));
  let m = new WebGLRenderTarget(4, 4, {
      type: HalfFloatType,
      format: RGBAFormat,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: !0,
      stencilBuffer: !1,
      depthTexture: b,
      samples: context.quality.msaa | 0,
      generateMipmaps: !1,
    }),
    A = null,
    _ = e.post !== "0";
  if (
    (e.ao === "0" && (context.quality.ao = !1),
    e.vol === "0" && (context.quality.volSteps = 0),
    e.bloom === "0" && (context.quality.bloom = !1),
    e.mb === "1" && (context.quality.motionBlur = !0),
    _)
  )
    try {
      A = createPostprocessing(n, context, {
        noiseTex: c,
      });
    } catch (ie) {
      ((_ = !1),
        console.error(
          "[render] post chain failed to initialise, using forward fallback: " +
            ((ie && ie.stack) || ie),
        ));
    }
  let M = !!(e.shot || e.show),
    E = !1,
    w = {
      t: 99,
      power: 0,
      value: 0,
    };
  context.events &&
    context.events.on &&
    context.events.on("thunder", (ie) => {
      ((w.t = 0), (w.power = Math.min(1, (ie && ie.intensity) || 0.6)));
      let F = Math.PI * (0.55 + Math.random() * 0.9);
      u.material.uniforms.uFlashDir.value
        .set(
          Math.cos(F),
          0.35 + Math.random() * 0.3,
          Math.sin(F) * (Math.random() < 0.5 ? -1 : 1),
        )
        .normalize();
    });
  let S = {
    scale: 1,
    enabled: !(e.shot || e.show || e.dynres === "0"),
    acc: 0,
    n: 0,
    settle: 3.5,
    upWait: 4,
    upDelay: 4,
    before: 0,
    from: 1,
    wasted: 0,
    hold: 0,
    top: 0,
    slow: 0,
    judder: 0,
  };
  // Dynamic resolution holds 60 fps: the average frame time of the last 45 frames (about a second)
  // steps the render scale down above DOWN ms and back up below UP ms. One 100 ms hitch in a window
  // averages 18.5 ms, so DOWN sits just above that. A step down that buys nothing means the frame is
  // waiting on draw calls rather than pixels: after two of those the pixels are given back and the
  // scale is left alone for a while. At the floor and still over SLOW ms, the preset drops. A lower
  // preset sheds pixels and passes, not draw calls, so a frame bound by draw calls drops it only as a
  // last resort, over STUCK ms.
  // Between UP and DOWN the average says nothing is wrong while one frame in ten or twenty misses its
  // refresh, which is seen as judder (a machine bound by its GPU sat there for half a minute at
  // 55 fps after a step up). So frames over MISS ms are counted as well: JUDDER of them in each of
  // three windows running is a step down too, and a step up waits for a window with at most one.
  // A step down goes as far as the frame time asks for at once: the cost that scales with pixels is
  // at most the whole frame, so scale * sqrt(TARGET / frame) is never lower than what is needed. The
  // window's single longest frame is left out of that, so one hitch does not size the step.
  const DOWN = 18.6,
    UP = 17.4,
    SLOW = 20,
    STUCK = 26,
    TARGET = 16.7,
    MISS = 20,
    JUDDER = 3;
  function z(ie) {
    if (!S.enabled || !_ || ie > 1500) return;
    if (((S.settle -= ie / 1e3), (S.upWait -= ie / 1e3), (S.hold -= ie / 1e3), S.settle > 0)) {
      ((S.acc = 0), (S.n = 0), (S.top = 0), (S.slow = 0));
      return;
    }
    if (
      ((S.acc += ie),
      S.n++,
      ie > S.top && (S.top = ie),
      ie > MISS && S.slow++,
      S.n < 45 && S.acc < 900)
    )
      return;
    let F = S.acc / S.n,
      typical = S.n > 1 ? (S.acc - S.top) / (S.n - 1) : F,
      slow = S.slow;
    ((S.acc = 0), (S.n = 0), (S.top = 0), (S.slow = 0));
    S.judder = F <= DOWN && slow >= JUDDER ? S.judder + 1 : 0;
    let down = F > DOWN || S.judder >= 3;
    let X = S.scale,
      stuck = !1;
    if (S.before) {
      ((S.wasted = F > S.before * 0.94 ? S.wasted + 1 : 0), (S.before = 0));
      S.wasted >= 2 &&
        ((stuck = !0), (S.wasted = 0), (S.hold = 45), (X = S.from), (S.upWait = 2));
    }
    if (
      (stuck ||
        (down && X > 0.6 && S.hold <= 0
          ? (S.wasted || (S.from = X),
            (S.before = F),
            (S.judder = 0),
            (X = Math.max(
              0.6,
              Math.min(X - 0.1, Math.floor(X * Math.sqrt(TARGET / typical) * 10 + 1e-6) / 10),
            )),
            (S.upDelay = Math.min(60, S.upDelay * 2)),
            (S.upWait = S.upDelay))
          : F < UP && slow <= 1 && X < 1 && S.upWait <= 0
            ? ((X = Math.min(1, X + 0.1)), (S.upWait = 2))
            : F < UP && X >= 1 && (S.upDelay = 4)),
      (X = Math.round(X * 10) / 10),
      S.hold > 0 ? F > STUCK : X <= 0.6 && F > SLOW)
    ) {
      S.floorHits = (S.floorHits || 0) + 1;
      let ne = {
        high: "medium",
        medium: "low",
      }[context.quality.name];
      if (S.floorHits >= 2 && ne && QUALITY_PRESETS[ne]) {
        ((S.floorHits = 0),
          (S.scale = 0.8),
          (S.settle = 2),
          (S.upDelay = 4),
          console.log(
            "[render] frame time " +
              F.toFixed(0) +
              " ms at minimum scale: dropping quality to " +
              ne,
          ));
        try {
          (N.setQuality({
            ...QUALITY_PRESETS[ne],
          }),
            context.events.emit("quality:auto", {
              name: ne,
            }));
        } catch {}
        return;
      }
    } else S.floorHits = 0;
    X !== S.scale && ((S.scale = X), (S.settle = 1), N.resize());
  }
  let H = [],
    O = {},
    q = (ie, F) => {
      O[ie] || ((O[ie] = 1), console.error(F));
    },
    U = {
      calls: 0,
      tris: 0,
    },
    T = 0,
    D = 0;
  // true while the camera is inside the campus hall (campus-level.js updateVisibility)
  function Se() {
    return !!(
      context.level &&
      context.level.visibility &&
      context.level.visibility.inHall
    );
  }
  // The view model (weapon and arms, layer 1) is drawn from the same scene as the world, by a camera
  // that no light is on the layer of. three.js keeps one light state per scene object and gives it a
  // new version whenever the set of lights it holds changes, so drawing world, view model, world,
  // ... had every lit material look its program up again in both passes of every frame (about 150
  // lookups a frame). The view pass is keyed by this stand-in instead: the same scene through its
  // prototype, a separate entry in the renderer's per-scene tables.
  const viewScene = Object.create(r);
  function C() {
    (a.updateMatrixWorld(!0),
      (l.matrixAutoUpdate = !1),
      (l.matrixWorldAutoUpdate = !1),
      l.matrixWorld.copy(a.matrixWorld),
      l.matrixWorldInverse.copy(l.matrixWorld).invert());
  }
  function G() {
    (n.toneMapping !== ACESFilmicToneMapping &&
      (n.toneMapping = ACESFilmicToneMapping),
      (n.toneMappingExposure =
        0.6 * N.exposure * (1 - Math.min(1, Math.max(0, N.post.fade)))),
      n.setRenderTarget(null),
      n.clear(),
      (n.shadowMap.needsUpdate = !(Se() && h.shadow.map)),
      n.render(r, a),
      n.clearDepth(),
      n.render(viewScene, l));
  }
  function j(ie) {
    (n.toneMapping !== NoToneMapping && (n.toneMapping = NoToneMapping),
      (n.toneMappingExposure = 1),
      n.setRenderTarget(m),
      n.clear(!0, !0, !1),
      // Inside the sealed hall the sun reaches nothing on screen and the surface (the roof with it) is
      // not drawn, so the map from before the descent is kept as it is.
      (!h.shadow.map ||
        (!Se() &&
          !context.level?.visibility?.sealed && // nor in rooms with none of the outside in view
          h.intensity > 0 && // not once the sun has set
          (context.quality.name === "high" || e.shot || (T & 1) === 0))) &&
        ((n.shadowMap.needsUpdate = !0),
        mapLight &&
          (mapLight.watch(h.shadow.map?.texture, f.width, f.height), mapLight.follow(f.move(a)))),
      n.render(r, a),
      E && (A.copyDepth(b), n.setRenderTarget(m)),
      s.depthRange(0, 0.05));
    let F = r.environmentIntensity,
      X = r.environment,
      ne =
        N.interiorEnv &&
        context.level &&
        context.level.interiorBoxes &&
        context.level.interiorBoxes[0],
      re = !!(
        ne &&
        ne.min &&
        a.position.x > ne.min.x &&
        a.position.x < ne.max.x &&
        a.position.z > ne.min.z &&
        a.position.z < ne.max.z &&
        a.position.y < ne.max.y
      );
    // (inside the hall, paint() has put the hall's probe in already, at HALL_GAIN; the weapon in the
    // hand keeps the strength it was tuned at)
    (re && (r.environment = N.interiorEnv),
      (r.environmentIntensity =
        F * (re ? Ky / Jy / (X === N.interiorEnv ? HALL_GAIN : 1) : 1) * (N.viewFill || 1.35) * (Se() ? N.power.view / N.power.hall : 1)));
    const inHand = context.dusk?.inHand();
    try {
      n.render(viewScene, l);
    } finally {
      (s.depthRange(0, 1), (r.environmentIntensity = F), (r.environment = X), inHand?.());
    }
    if (
      (A.run({
        hdr: m,
        camera: a,
        sun: h,
        dt: ie,
        post: N.post,
        exposure: N.exposure,
        time: context.time ? context.time.t : T / 60,
        fast: M,
        thunder: w.value,
      }),
      n.setRenderTarget(null),
      o.post)
    )
      throw new Error("a post shader failed to compile");
  }
  // One frame's passes: the occasional pre-passes, then world, view model and post.
  function paint(ie) {
    // Campus: hall and surface batches are drawn by where the camera is. A frame that has to build
    // the sun's shadow map from nothing draws everything, so the hall roof is in the map.
    context.level &&
      context.level.updateVisibility &&
      context.level.updateVisibility(a, !h.shadow.map);
    context.dusk?.frame(ie, Se());
    // In the research station there is no light but what is carried in (src/world/station-shell.js): the
    // air between here and the far wall does not glow either.
    const { gloom: dark = 0, sealed = false } = context.level?.visibility || {},
      { tune } = N;
    if (tune) {
      const was = tune.gloom || 0;
      tune.gloom = was + Math.max(-ie / 0.8, Math.min(ie / 0.8, dark - was));
      tune.sealed = sealed;
    }
    const haze = r.fog?.density;
    dark > 0 && haze && (r.fog.density = haze * (1 - dark));
    // Below high the sun's shadow map is redrawn every other frame (see j); pre-passes that are occasional
    // themselves are told which frames those are, so they can keep off them.
    let shadowFrame =
      !Se() && context.quality.name !== "high" && !e.shot && (T & 1) === 0;
    // Down in the hall everything that has no environment of its own (bodies, the weapons they
    // carry, crates, doors, effects) is lit by the hall's probe, like the hall's walls and floor,
    // not by the sky over the roof. Both maps are the same size, so no program changes with it.
    let skyEnv = null,
      skyGain = 0;
    Se() &&
      N.interiorEnv &&
      r.environment !== N.interiorEnv &&
      ((skyEnv = r.environment),
      (skyGain = r.environmentIntensity),
      (r.environment = N.interiorEnv),
      (r.environmentIntensity = skyGain * HALL_GAIN * N.power.hall));
    // The sun's shadow map is not redrawn down there, so far from the entrance the sun comes in
    // through the roof. Lost in the hall's own light, it must not show without it.
    const sunGain = h.intensity;
    Se() && (h.intensity = sunGain * N.power.hall);
    try {
      paintPasses(ie, shadowFrame);
    } finally {
      dark > 0 && haze && (r.fog.density = haze);
      h.intensity = sunGain;
      skyEnv && ((r.environment = skyEnv), (r.environmentIntensity = skyGain));
    }
  }
  function paintPasses(ie, shadowFrame) {
    for (let ne of H)
      try {
        ne(n, r, a, { shadowFrame });
      } catch (re) {
        q("pre", "[render] pre-pass threw: " + ((re && re.stack) || re));
      }
    if (_)
      try {
        j(ie);
      } catch (ne) {
        _ = !1;
        try {
          (s.depthRange(0, 1), n.setRenderTarget(null));
        } catch {}
        (console.error(
          "[render] advanced pipeline disabled, falling back to forward rendering: " +
            ((ne && ne.stack) || ne),
        ),
          N.resize());
      }
    (_ || G(),
      (U = {
        calls: n.info.render.calls,
        tris: n.info.render.triangles,
      }));
  }
  let N = {
      renderer: n,
      scene: r,
      camera: a,
      viewCamera: l,
      sun: h,
      mapLight,
      sky: u.mesh,
      sunDir: sunDirection.clone(),
      lightPool: x,
      torchLights,
      // The hall's light (src/world/campus-level.js setHallPower), 0..1: how much of its probe is left
      // for what stands in it, and for the gun in the hand.
      power: { hall: 1, view: 1 },
      post: {
        damage: 0,
        lowHealth: 0,
        ads: 0,
        flash: 0,
        fade: 0,
        saturation: 1,
        focusDist: 0,
        shake: 0,
        wet: 1,
      },
      exposure: 1,
      env: y ? y.texture : null,
      interiorEnv: null,
      resolution: new Vector2(4, 4),
      depthTextureIsLive: !1,
      tune: A ? A.TUNE : {},
      get advanced() {
        return _;
      },
      get autoExposure() {
        return A ? A.autoExposure : !1;
      },
      set autoExposure(ie) {
        A && (A.autoExposure = !!ie);
      },
      get depthTexture() {
        if (!A) return null;
        E = !0;
        try {
          return A.ensureDepthCopy();
        } catch {
          return null;
        }
      },
      addPrePass(ie) {
        H.push(ie);
        return () => {
          const index = H.indexOf(ie);
          if (index >= 0) H.splice(index, 1);
        };
      },
      renderWorld(ie, F) {
        let X = n.getRenderTarget(),
          ne = n.shadowMap.needsUpdate,
          re = n.toneMapping,
          $ = n.toneMappingExposure,
          ue = ie.layers.mask;
        (ie.layers.disable(zc),
          (n.shadowMap.needsUpdate = !1),
          (n.toneMapping = NoToneMapping),
          (n.toneMappingExposure = 1));
        try {
          (n.setRenderTarget(F), n.clear(), n.render(r, ie));
        } finally {
          ((ie.layers.mask = ue),
            n.setRenderTarget(X),
            (n.shadowMap.needsUpdate = ne),
            (n.toneMapping = re),
            (n.toneMappingExposure = $));
        }
      },
      async onLevelReady() {
        n.shadowMap.needsUpdate = !0;
        // before the hall's probe below: its shadows are looked up through the live map's place
        mapLight && mapLight.follow(f.move(a));
        const warmRoots = context.campus ? [
          context.enemies?.debug?.hounds?.[0]?.rig?.group,
          context.enemies?.debug?.gulls?.[0]?.rig?.group,
          context.weapon?.root,
        ].filter(Boolean) : [];
        const warmVisibility = warmRoots.map(root => root.visible);
        // Pool members stay inactive; temporarily include their materials in
        // compilation so the first wave and the first ADS do not compile them.
        warmRoots.forEach(root => { root.visible=true; });
        try {
          K();
        } catch (ie) {
          console.error(
            "[render] interior probe failed: " + ((ie && ie.stack) || ie),
          );
        }
        try {
          if (
            (_ && n.setRenderTarget(m),
            await n.compileAsync(r, a),
            context.campus && await n.compileAsync(viewScene, l),
            N.interiorEnv)
          ) {
            let ie = r.environment;
            r.environment = N.interiorEnv;
            try {
              n.compile(viewScene, l);
              n.compile(r, a);
            } finally {
              r.environment = ie;
            }
          }
        } catch {} finally {
          warmRoots.forEach((root,index)=>{root.visible=warmVisibility[index];});
        }
        (n.setRenderTarget(null), (S.settle = 3.5), (S.acc = 0), (S.n = 0), (S.top = 0), (S.slow = 0), (S.judder = 0));
      },
      setQuality(ie) {
        context.quality = ie;
        let F = p();
        h.shadow.mapSize.x !== F &&
          (sizeShadow(),
          h.shadow.map && (h.shadow.map.dispose(), (h.shadow.map = null)));
        let X = ie.msaa | 0;
        (m.samples !== X && ((m.samples = X), m.dispose()),
          A && A.applyQuality(),
          N.resize());
      },
      resize() {
        let ie = Math.max(2, t.clientWidth || window.innerWidth),
          F = Math.max(2, t.clientHeight || window.innerHeight),
          X = Math.min(window.devicePixelRatio || 1, 2),
          ne = context.quality.scale || 1;
        if (_) {
          (n.setPixelRatio(X), n.setSize(ie, F, !1));
          let $ =
              {
                low: 1e6,
                medium: 15e5,
                high: 37e5,
              }[context.quality.name] || 37e5;
          let [me,ee] = renderTargetSize(ie,F,X,ne,S.scale,$);
          (m.setSize(me, ee),
            (b.image.width !== me || b.image.height !== ee) &&
              ((b.image.width = me),
              (b.image.height = ee),
              (b.needsUpdate = !0)),
            A && A.resize(me, ee),
            N.resolution.set(me, ee));
        } else
          (n.setPixelRatio(X * ne),
            n.setSize(ie, F, !1),
            N.resolution.set(Math.round(ie * X * ne), Math.round(F * X * ne)));
        ((a.aspect = l.aspect = ie / F),
          a.updateProjectionMatrix(),
          l.updateProjectionMatrix());
      },
      frame(ie) {
        let F = performance.now();
        (D && z(F - D), (D = F), T++, n.info.reset(), x.update(ie));
        let X = context.time ? context.time.t : T / 60;
        ((u.material.uniforms.uTime.value = X),
          (w.t += ie),
          (w.value =
            w.t < 0.9
              ? w.power *
                Math.exp(-w.t * 5) *
                (0.55 + 0.45 * Math.sin(w.t * 47) * Math.sin(w.t * 13 + 1)) *
                0.35
              : 0),
          (u.material.uniforms.uFlash.value = Math.max(0, w.value)),
          C());
        // A frame draws the scene up to four times (reflection, scope, world, view model) and
        // three.js recomputes every world matrix in it, hidden pool members included, on each of
        // those. Nothing moves between them, so it is done once here.
        (r.updateMatrixWorld(), (r.matrixWorldAutoUpdate = !1));
        try {
          context.enemies?.updateSquadDetail?.(a, context.quality.name);
          paint(ie);
        } finally {
          r.matrixWorldAutoUpdate = !0;
        }
      },
      stats() {
        let ie = n.info;
        return {
          calls: U.calls,
          tris: U.tris,
          geos: ie.memory.geometries,
          tex: ie.memory.textures,
          programs: ie.programs ? ie.programs.length : 0,
          res: [N.resolution.x, N.resolution.y],
          scale: S.scale,
          advanced: _,
          softShadows: d,
          adapt: A && e.shot ? A.readAdapt() : void 0,
        };
      },
    },
    Q = null;
  function K() {
    let ie = context.level && context.level.interiorBoxes;
    if (!ie || !ie.length) return;
    let F = ie[0],
      X = (F.min.x + F.max.x) / 2,
      ne = (F.min.z + F.max.z) / 2,
      re = F.min.y + Math.min(2.4, (F.max.y - F.min.y) * 0.4);
    // The map may name the point to capture from (campus: above the hall's partitions).
    F.probe && ((X = F.probe[0]), (re = F.probe[1]), (ne = F.probe[2]));
    // the capture looks out from inside the hall: every set has to be drawn for it
    context.level.updateVisibility &&
      context.level.updateVisibility({ position: { x: X, y: re, z: ne } }, !0);
    if (!Q) {
      // 256, the size of the sky's own map (sky.js): materials can change from one to the other
      // without a new program.
      let ee = new WebGLCubeRenderTarget(256, {
        type: HalfFloatType,
        generateMipmaps: !1,
      });
      ((Q = {
        cubeRT: ee,
        cam: new CubeCamera(0.15, 300, ee),
        pmrem: new PMREMGenerator(n),
        out: null,
      }),
        Q.cam.layers.set(vf));
    }
    (Q.cam.position.set(X, re, ne), Q.cam.updateMatrixWorld(!0));
    let $ = n.toneMapping;
    ((n.toneMapping = NoToneMapping),
      (u.material.uniforms.uEnv.value = 1),
      (n.shadowMap.needsUpdate = !0));
    try {
      Q.cam.update(n, r);
    } finally {
      ((u.material.uniforms.uEnv.value = 0),
        (n.toneMapping = $),
        n.setRenderTarget(null));
    }
    (Q.out && Q.out.dispose(),
      (Q.out = Q.pmrem.fromCubemap(Q.cubeRT.texture)),
      (N.interiorEnv = Q.out.texture));
    let ue = 0,
      me = new Set();
    (r.traverse((ee) => {
      let B = ee.material
        ? Array.isArray(ee.material)
          ? ee.material
          : [ee.material]
        : null;
      if (B)
        for (let P of B)
          !P ||
            me.has(P) ||
            !P.userData ||
            P.userData.interior !== !0 ||
            !("envMap" in P) ||
            (me.add(P),
            (P.envMap = N.interiorEnv),
            P.userData.keepEnvIntensity || (P.envMapIntensity = Ky),
            (P.needsUpdate = !0),
            ue++);
    }),
      ue &&
        console.log(`[render] interior probe assigned to ${ue} material(s)`));
  }
  ((N.captureInteriorProbe = K),
    N.resize(),
    window.addEventListener("resize", () => N.resize()));
  try {
    let ie = new MeshStandardMaterial({
        color: 8421504,
      }),
      F = new Mesh(new BoxGeometry(1, 1, 1), ie);
    ((F.castShadow = F.receiveShadow = !0),
      F.position.set(0, 0.5, -3),
      r.add(F));
    let X = () => {
      (C(), _ ? j(0.016) : G());
    };
    try {
      X();
    } catch (ne) {
      _ &&
        ((_ = !1),
        console.error(
          "[render] advanced pipeline failed its self test, using forward fallback: " +
            ((ne && ne.message) || ne),
        ));
    }
    if (o.shadow && d) {
      (Xy(),
        (d = !1),
        (o.shadow = !1),
        (n.shadowMap.type = PCFSoftShadowMap),
        (h.shadow.radius = 2),
        ie.dispose(),
        (F.material = new MeshStandardMaterial({
          color: 8421505,
        })),
        console.warn(
          "[render] soft shadow chunk rejected by the driver, using stock PCF",
        ));
      try {
        X();
      } catch {
        _ = !1;
      }
    }
    if (
      (o.sky && console.error("[render] sky shader failed to compile"),
      r.remove(F),
      F.geometry.dispose(),
      ie.dispose(),
      F.material.dispose(),
      !_)
    ) {
      try {
        (s.depthRange(0, 1), n.setRenderTarget(null));
      } catch {}
      N.resize();
    }
    T = 0;
  } catch (ie) {
    console.error("[render] self test threw: " + ((ie && ie.stack) || ie));
  }
  return N;
}

function showcaseRenderer(context) {
  let e = new Group();
  e.name = "render-showcase";
  let t = (h) => (e.add(h), h),
    n = new SphereGeometry(0.42, 48, 24);
  for (let h = 0; h < 2; h++)
    for (let f = 0; f < 7; f++) {
      let p = new MeshStandardMaterial({
          color: h ? 12170408 : 8006172,
          roughness: 0.06 + f * 0.15,
          metalness: h ? 1 : 0,
        }),
        d = new Mesh(n, p);
      (d.position.set(-3.6 + f * 1.2, 0.42 + h * 1.05, h * -1.1),
        (d.castShadow = d.receiveShadow = !0),
        t(d));
    }
  let s = [
    ["paint_orange", -5.2, 1.4, 1.3, 1.2, 2.2],
    ["steel_worn", 4.6, 1, 0.9, 1, 1.6],
    ["paint_teal", 5.6, 0.6, 2.4, 0.9, 3.6],
    ["concrete", -2.2, 0.5, 0.5, 2.6, 3.2],
  ];
  for (let [h, f, p, d, v, g] of s) {
    let x = createMesh(
      beveledBoxGeometry(p, d, v, 0.03, "bottom"),
      context.mats.get(h),
    );
    (x.position.set(f, 0, g), (x.rotation.y = f * 0.2), t(x));
  }
  for (let h = 0; h < 5; h++) {
    let f = createMesh(
      beveledBoxGeometry(0.5, 0.5, 0.5, 0.02, "bottom"),
      context.mats.get("wood_pallet"),
    );
    (f.position.set(0.5 + h * 0.52, 0, 3.4 + (h % 2) * 0.04), t(f));
  }
  {
    let h = createMesh(
      beveledBoxGeometry(0.5, 0.5, 0.5, 0.02, "bottom"),
      context.mats.get("wood_pallet"),
    );
    (h.position.set(1.3, 0.5, 3.42), (h.rotation.y = 0.3), t(h));
  }
  let o = context.mats.get("concrete_dirty"),
    r = 9,
    a = 7.5,
    l = [
      [-14, -5.2],
      [-4.7, -1.6],
      [-1.1, 1.9],
      [2.4, 5.6],
      [6.3, 14],
    ];
  for (let [h, f] of l) {
    let p = createMesh(boxGeometry(0.4, a, f - h, "bottom"), o);
    (p.position.set(r, 0, (h + f) / 2), t(p));
  }
  {
    let h = createMesh(boxGeometry(0.4, 1.2, 28, "bottom"), o);
    (h.position.set(r, a, 0), t(h));
  }
  let c = [
    [-12, 0, -9, 6, 4, 0.3],
    [-12, 0, -3, 6, 4, 0.3],
    [-15, 0, -6, 0.3, 4, 6.3],
    [-12, 4, -6, 6.6, 0.3, 6.6],
  ];
  for (let [h, f, p, d, v, g] of c) {
    let x = createMesh(
      boxGeometry(d, v, g, "bottom"),
      context.mats.get("steel_dark"),
    );
    (x.position.set(h, f, p), t(x));
  }
  {
    let h = new Mesh(
      boxGeometry(2.4, 0.06, 0.06),
      context.mats.emissive(16756832, 14),
    );
    (h.position.set(-12, 3.6, -6), t(h));
  }
  {
    let h = new Mesh(
      new SphereGeometry(0.06, 12, 8),
      context.mats.emissive(16726560, 30),
    );
    (h.position.set(4.6, 1.02, 1.6), t(h));
  }
  return (
    context.scene.add(e),
    {
      cam: [-8.5, 1.7, 4.2],
      target: [3, 1.5, 0.4],
      update: () => {
        let h = context.render.post,
          f = Math.round(context.camera.position.y * 1e3) % 10;
        ((h.damage = f === 1 ? 0.8 : 0),
          (h.lowHealth = f === 2 ? 0.85 : 0),
          (h.ads = f === 3 ? 1 : 0),
          (h.flash = f === 4 ? 0.35 : 0),
          (h.fade = f === 5 ? 0.5 : 0));
      },
    }
  );
}

export { createRenderer, rendererShowcaseModule, showcaseRenderer };
