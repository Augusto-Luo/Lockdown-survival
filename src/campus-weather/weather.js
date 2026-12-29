// Campus rain and material study, integrated with the existing FPS renderer.
// Reuses its sky, light and environment; rain/splashes use one instanced draw each.
import { createPuddleReflection } from "./puddle-reflection.js";
import {
  isGlassName,
  isGroundName,
  isLeafName,
  isPaintedFacadeName,
} from "./material-kinds.js";

const FIELD_SIZE = 320;
const MAX_SHELTERS = 64;

function isGroundMaterial(material) {
  return isGroundName(material?.name) && !material.userData.indoors;
}

const mirrorUniformsGLSL = "uniform sampler2D cwReflection;uniform mat4 cwReflectionVP;uniform vec2 cwReflectionTexel;uniform float cwReflectionWeight,cwReflectionPlane;";
// The planar mirror (puddle-reflection.js) laid on a floor, just before the colour goes out. `polish`:
// how much of it a floor under a roof shows all over, in GLSL; null outdoors, where it shows in puddles.
const mirrorPass = (polish) => `
        float cwPlaneMask=(1.-smoothstep(.055,.19,abs(vCwWorld.y-cwReflectionPlane)))*smoothstep(.65,.96,normalize(vCwNormal).y);
        // outdoors the mirror shows where water stands; a sealed floor is polished all over
        float cwMirrorMix=cwReflectionWeight*cwPlaneMask*${polish ?? "smoothstep(.18,.58,cwPool)"};
        if(cwMirrorMix>.004){
          vec4 cwProjected=cwReflectionVP*vec4(vCwWorld.x,cwReflectionPlane,vCwWorld.z,1.);
          vec2 cwRuv=cwProjected.xy/max(.001,cwProjected.w)*.5+.5;
          vec2 cwEdge=min(cwRuv,1.-cwRuv);
          float cwValid=step(.001,cwProjected.w)*smoothstep(.005,.05,min(cwEdge.x,cwEdge.y));
          vec2 cwDistort=vec2(cwRipple,-cwRipple*.7)*.65;
          vec2 cwBlur=cwReflectionTexel*${polish ? "1.15" : "mix(1.5,.65,cwPool)"};
          // a glint of the sun is one texel of the picture and would come out as a block: held down
          const vec3 cwGlint=vec3(${polish ? "1e3" : "1.3"});
          vec3 cwMirror=(min(texture2D(cwReflection,cwRuv+cwDistort+vec2(cwBlur.x,0.)).rgb,cwGlint)+
                         min(texture2D(cwReflection,cwRuv+cwDistort-vec2(cwBlur.x,0.)).rgb,cwGlint)+
                         min(texture2D(cwReflection,cwRuv+cwDistort+vec2(0.,cwBlur.y)).rgb,cwGlint))*.333333;
          float cwGrazing=pow(1.-clamp(abs(dot(normal,normalize(vViewPosition))),0.,1.),2.);
          ${
            polish
              ? // resin over a pale base: the room shows in it. Dark things darken the floor (the blend),
                // lamps stand out on it (the added part); both grow toward grazing angles
                "float cwGloss=cwMirrorMix*cwValid;outgoingLight=mix(outgoingLight,cwMirror,mix(.2,.46,cwGrazing)*cwGloss)+cwMirror*mix(.1,.42,cwGrazing)*cwGloss;"
              : "float cwFresnel=mix(.13,.64,cwGrazing);outgoingLight=mix(outgoingLight,cwMirror*vec3(.78,.88,.93),cwMirrorMix*cwValid*cwFresnel);"
          }
        }`;

const noiseGLSL = `
float cwHash(vec2 p) { return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
float cwNoise(vec2 p) {
  vec2 a=floor(p), b=fract(p); b=b*b*(3.0-2.0*b);
  return mix(mix(cwHash(a),cwHash(a+vec2(1.,0.)),b.x),
             mix(cwHash(a+vec2(0.,1.)),cwHash(a+vec2(1.,1.)),b.x),b.y);
}
float cwPuddle(vec2 p) {
  float n=.68*cwNoise(p*.085)+.32*cwNoise(p*.27+13.);
  return smoothstep(.57,.73,n);
}
`;

function fract(x) {
  return x - Math.floor(x);
}
function hash(x, y) {
  return fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453);
}
function smooth(a, b, x) {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function noise(x, y) {
  const ix = Math.floor(x),
    iy = Math.floor(y);
  const fx = smooth(0, 1, fract(x)),
    fy = smooth(0, 1, fract(y));
  return (
    (hash(ix, iy) * (1 - fx) + hash(ix + 1, iy) * fx) * (1 - fy) +
    (hash(ix, iy + 1) * (1 - fx) + hash(ix + 1, iy + 1) * fx) * fy
  );
}
function puddle(x, z) {
  return smooth(
    0.57,
    0.73,
    0.68 * noise(x * 0.085, z * 0.085) +
      0.32 * noise(x * 0.27 + 13, z * 0.27 + 13),
  );
}

function shelterBox(THREE, b) {
  const lo = b.min || b.bounds?.min;
  const hi = b.max || b.bounds?.max;
  if (!lo || !hi) return null;
  const vec = (p) =>
    Array.isArray(p)
      ? new THREE.Vector3(...p)
      : new THREE.Vector3(p.x, p.y, p.z);
  return { min: vec(lo), max: vec(hi) };
}

function makeQuadGeometry(THREE, count) {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      [-0.5, 0, 0, 0.5, 0, 0, -0.5, 1, 0, 0.5, 1, 0],
      3,
    ),
  );
  g.setIndex([0, 1, 2, 2, 1, 3]);
  const seed = new Float32Array(count * 4);
  for (let i = 0; i < count; i++)
    for (let k = 0; k < 4; k++)
      seed[i * 4 + k] = hash(i * 1.317 + k * 17, 11 + k * 2.7);
  g.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seed, 4));
  g.instanceCount = count;
  return g;
}

export function createWeather({
  THREE,
  renderer,
  scene,
  camera,
  sun,
  sky,
  shelters: initialShelters = [],
  roomSun = null, // src/campus-weather/room-sun.js: daylight in rooms
  quality = "balanced",
}) {
  let rainy = true,
    rainTarget = 1,
    wetness = 1,
    rainStrength = 1,
    time = 0,
    shelters = [],
    disposed = false,
    reflectionsEnabled = true;
  let groundTriangles = [];
  const resources = [],
    modifiedMaterials = new Set();
  const reflectionExcluded = new Set();
  const reflection = createPuddleReflection(THREE, reflectionExcluded, fieldAt);
  const fieldBounds = new THREE.Vector4(-70, -230, 370, 370);
  const fieldData = new Float32Array(FIELD_SIZE * FIELD_SIZE * 4);
  for (let i = 0; i < FIELD_SIZE * FIELD_SIZE; i++) {
    fieldData[i * 4] = 0.31;
    fieldData[i * 4 + 1] = 0;
    fieldData[i * 4 + 2] = 1;
    fieldData[i * 4 + 3] = -1e6;
  }
  const field = new THREE.DataTexture(
    fieldData,
    FIELD_SIZE,
    FIELD_SIZE,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  field.minFilter = THREE.NearestFilter;
  field.magFilter = THREE.NearestFilter;
  field.needsUpdate = true;
  resources.push(field);
  const common = {
    cwTime: { value: 0 },
    cwWet: { value: 1 },
    cwRain: { value: 1 },
    cwField: { value: field },
    cwBounds: { value: fieldBounds },
  };
  const previousFog = scene.fog;
  const fog = new THREE.FogExp2(0x5c707a, 0.0041);
  scene.fog = fog;
  // Sun and air by day. src/render/dusk.js takes them on from here as a match grows late.
  const day = { sun: sun?.intensity ?? 0, density: fog.density, color: fog.color.clone(), changed: 0 };
  const rainUniforms = {
    ...common,
    uViewer: { value: new THREE.Vector3() },
    uRight: { value: new THREE.Vector3(1, 0, 0) },
    uRain: { value: 1 },
    uShelterCount: { value: 0 },
    uShelterMin: {
      value: Array.from(
        { length: MAX_SHELTERS },
        () => new THREE.Vector3(1e6, 1e6, 1e6),
      ),
    },
    uShelterMax: {
      value: Array.from(
        { length: MAX_SHELTERS },
        () => new THREE.Vector3(-1e6, -1e6, -1e6),
      ),
    },
  };
  const rainGeom = makeQuadGeometry(THREE, 5600);
  const rainMat = new THREE.ShaderMaterial({
    uniforms: rainUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    vertexShader: `attribute vec4 aSeed;uniform float cwTime,uRain;uniform vec3 uViewer,uRight;
      uniform int uShelterCount;uniform vec3 uShelterMin[${MAX_SHELTERS}],uShelterMax[${MAX_SHELTERS}];
      varying vec2 vUV;varying float vAlpha;
      void main(){
        float range=88.,height=34.;
        vec3 p=vec3(
          uViewer.x+mod(aSeed.x*range-uViewer.x+cwTime*2.8+range*.5,range)-range*.5,
          mod(aSeed.y*height-cwTime*(15.+5.*aSeed.w),height)+max(.0,uViewer.y-9.),
          uViewer.z+mod(aSeed.z*range-uViewer.z-cwTime*.8+range*.5,range)-range*.5);
        float visible=uRain;
        for(int i=0;i<${MAX_SHELTERS};i++){
          if(i>=uShelterCount)break;
          vec3 lo=uShelterMin[i],hi=uShelterMax[i];
          if(p.x>lo.x&&p.x<hi.x&&p.z>lo.z&&p.z<hi.z&&p.y<hi.y+.08&&p.y>lo.y-.2)visible=0.;
        }
        float dist=length(p.xz-uViewer.xz);
        vAlpha=visible*(1.-smoothstep(29.,44.,dist))*smoothstep(1.5,5.,length(p-uViewer))*(.25+.2*aSeed.w);
        vUV=position.xy+vec2(.5,0.);
        float len=mix(.65,1.35,aSeed.w);
        p+=uRight*position.x*.023+vec3(-.17,1.,.045)*position.y*len;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `varying vec2 vUV;varying float vAlpha;
      void main(){float a=(1.-abs(vUV.x-.5)*2.)*sin(vUV.y*3.14159)*vAlpha;
        gl_FragColor=vec4(.61,.72,.77,a);#include <colorspace_fragment>}`.replace(
      ";#include",
      ";\n#include",
    ),
  });
  const rain = new THREE.Mesh(rainGeom, rainMat);
  rain.name = "gpu-rain";
  rain.frustumCulled = false;
  rain.renderOrder = 5;
  scene.add(rain);
  resources.push(rainGeom, rainMat);
  const splashUniforms = {
    ...common,
    uViewer: rainUniforms.uViewer,
    uRain: rainUniforms.uRain,
  };
  const splashGeom = makeQuadGeometry(THREE, 800);
  const splashMat = new THREE.ShaderMaterial({
    uniforms: splashUniforms,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    vertexShader: `attribute vec4 aSeed;uniform float cwTime,uRain;uniform vec3 uViewer;
      uniform sampler2D cwField;uniform vec4 cwBounds;varying vec2 vUV;varying float vLife,vAlpha;
      ${noiseGLSL}
      void main(){
        float range=38.;
        vec2 xz=uViewer.xz+mod(aSeed.xy*range-uViewer.xz+range*.5,range)-range*.5;
        vec2 uv=(xz-cwBounds.xy)/cwBounds.zw;
        vec4 ground=texture2D(cwField,clamp(uv,0.,1.));
        vLife=fract(cwTime*(1.7+aSeed.z*.7)+aSeed.w*17.);
        float valid=step(0.,uv.x)*step(uv.x,1.)*step(0.,uv.y)*step(uv.y,1.);
        vAlpha=uRain*ground.g*ground.b*valid*(1.-smoothstep(11.,19.,length(xz-uViewer.xz)));
        vAlpha*=mix(.3,.75,cwPuddle(xz));
        float radius=.022+vLife*.128;
        vec2 q=(position.xy-vec2(0.,.5))*2.;vUV=q;
        vec3 p=vec3(xz.x+q.x*radius,ground.r+.025,xz.y+q.y*radius);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader: `varying vec2 vUV;varying float vLife,vAlpha;
      void main(){float r=length(vUV);float ring=1.-smoothstep(.035,.13,abs(r-.72));
        float alpha=ring*(1.-vLife)*vAlpha*.25;
        gl_FragColor=vec4(.55,.66,.69,alpha);
        #include <colorspace_fragment>
      }`,
  });
  const splashes = new THREE.Mesh(splashGeom, splashMat);
  splashes.name = "gpu-splashes";
  splashes.frustumCulled = false;
  splashes.renderOrder = 4;
  scene.add(splashes);
  resources.push(splashGeom, splashMat);
  reflectionExcluded.add(rain);
  reflectionExcluded.add(splashes);

  function exposureAt(x, z, y = 1.7) {
    let exposure = 1;
    for (const b of shelters) {
      if (y > b.max.y + 0.1 || y < b.min.y - 0.2) continue;
      const inset = Math.min(
        x - b.min.x,
        b.max.x - x,
        z - b.min.z,
        b.max.z - z,
      );
      if (inset > -0.35)
        exposure = Math.min(exposure, 1 - smooth(-0.35, 0.7, inset));
    }
    return exposure;
  }
  function shelterTopAt(x, z) {
    let top = -1e6;
    for (const b of shelters) {
      const inset = Math.min(
        x - b.min.x,
        b.max.x - x,
        z - b.min.z,
        b.max.z - z,
      );
      if (inset > -0.35) top = Math.max(top, b.max.y);
    }
    return top;
  }
  function bakeField() {
    // A small height/exposure field is shared by wet materials, splashes and sound.
    // Rasterizing designated ground triangles avoids thousands of scene raycasts.
    const minX = fieldBounds.x,
      minZ = fieldBounds.y,
      stepX = fieldBounds.z / FIELD_SIZE,
      stepZ = fieldBounds.w / FIELD_SIZE;
    for (let k = 0; k < FIELD_SIZE * FIELD_SIZE; k++) {
      fieldData[k * 4] = -0.5;
      fieldData[k * 4 + 1] = 0;
      fieldData[k * 4 + 2] = 1;
    }
    for (const tri of groundTriangles) {
      const [a, b, c] = tri;
      const denom = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      if (Math.abs(denom) < 1e-6) continue;
      const x0 = Math.max(
        0,
        Math.floor((Math.min(a.x, b.x, c.x) - minX) / stepX),
      );
      const x1 = Math.min(
        FIELD_SIZE - 1,
        Math.ceil((Math.max(a.x, b.x, c.x) - minX) / stepX),
      );
      const z0 = Math.max(
        0,
        Math.floor((Math.min(a.z, b.z, c.z) - minZ) / stepZ),
      );
      const z1 = Math.min(
        FIELD_SIZE - 1,
        Math.ceil((Math.max(a.z, b.z, c.z) - minZ) / stepZ),
      );
      for (let z = z0; z <= z1; z++)
        for (let x = x0; x <= x1; x++) {
          const wx = minX + (x + 0.5) * stepX,
            wz = minZ + (z + 0.5) * stepZ;
          const u =
            ((b.z - c.z) * (wx - c.x) + (c.x - b.x) * (wz - c.z)) / denom;
          const v =
            ((c.z - a.z) * (wx - c.x) + (a.x - c.x) * (wz - c.z)) / denom;
          if (u < -0.001 || v < -0.001 || u + v > 1.001) continue;
          const y = u * a.y + v * b.y + (1 - u - v) * c.y,
            k = (z * FIELD_SIZE + x) * 4;
          if (fieldData[k + 1] && y < fieldData[k]) continue;
          fieldData[k] = y;
          fieldData[k + 1] = 1;
        }
    }
    for (let z = 0; z < FIELD_SIZE; z++)
      for (let x = 0; x < FIELD_SIZE; x++) {
        const k = (z * FIELD_SIZE + x) * 4;
        const wx = minX + (x + 0.5) * stepX,
          wz = minZ + (z + 0.5) * stepZ;
        fieldData[k + 2] = exposureAt(
          wx,
          wz,
          fieldData[k] + 0.1,
        );
        // Alpha records the highest roof over this column. An elevated WET_
        // deck must stop inheriting ground shelter only after clearing that roof.
        fieldData[k + 3] = shelterTopAt(wx, wz);
      }
    field.needsUpdate = true;
  }
  function setShelters(boxes) {
    shelters = boxes
      .map((b) => shelterBox(THREE, b))
      .filter(Boolean)
      .slice(0, MAX_SHELTERS);
    rainUniforms.uShelterCount.value = shelters.length;
    for (let i = 0; i < MAX_SHELTERS; i++) {
      rainUniforms.uShelterMin.value[i].copy(
        shelters[i]?.min || new THREE.Vector3(1e6, 1e6, 1e6),
      );
      rainUniforms.uShelterMax.value[i].copy(
        shelters[i]?.max || new THREE.Vector3(-1e6, -1e6, -1e6),
      );
    }
    bakeField();
  }
  // vCwWorld and vCwNormal: where a fragment is on the map and which way it faces
  function worldVaryings(vertexShader, declare = "", assign = "") {
    return vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vCwWorld;varying vec3 vCwNormal;${declare}`)
      .replace(
        "#include <worldpos_vertex>",
        `#include <worldpos_vertex>
        vec4 cwWorld=vec4(transformed,1.);
        #ifdef USE_BATCHING
          cwWorld=batchingMatrix*cwWorld;
        #endif
        #ifdef USE_INSTANCING
          cwWorld=instanceMatrix*cwWorld;
        #endif
        vCwWorld=(modelMatrix*cwWorld).xyz;
        vCwNormal=inverseTransformDirection(transformedNormal,viewMatrix);
        ${assign}`,
      );
  }
  function lightInRooms(fragmentShader) {
    return fragmentShader.replace(
      "#include <lights_fragment_begin>",
      "cwRoom(vCwWorld,normalize(vCwNormal));\n#include <lights_fragment_begin>",
    ).replace(
      "#include <lights_fragment_maps>",
      `#include <lights_fragment_maps>
        #if defined( USE_ENVMAP ) && defined( RE_IndirectDiffuse )
          iblIrradiance=iblIrradiance*cwDayFill+cwDay;
        #endif
        #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
          radiance*=mix(1.,.35,cwIndoors);
        #endif`,
    );
  }
  // For surfaces the rain leaves alone (decals, glass): the rooms' light and nothing else.
  function patchRoomsOnly(material) {
    if (!roomSun) return;
    const oldCompile = material.onBeforeCompile;
    const oldCache = material.customProgramCacheKey?.bind(material);
    material.onBeforeCompile = (shader) => {
      oldCompile?.call(material, shader, renderer);
      Object.assign(shader.uniforms, roomSun.uniforms);
      shader.vertexShader = worldVaryings(shader.vertexShader);
      shader.fragmentShader = lightInRooms(
        shader.fragmentShader.replace(
          "#include <common>",
          `#include <common>\nvarying vec3 vCwWorld,vCwNormal;${roomSun.glsl}`,
        ),
      );
    };
    material.customProgramCacheKey = () => `${oldCache?.() || ""}:campus-rooms`;
    material.needsUpdate = true;
  }
  // For the unlit rooms of the research station (src/world/station-shell.js): never wet, no window to
  // reckon with, and whatever lies at the height of the floor is polished like the bunker's. `indoors`:
  // { at, from, above }, no sun gets in further than `from` metres from `at` (x, z) and higher than `above`.
  function patchIndoors(material) {
    const { at, from, above } = material.userData.indoors,
      windowless = `( vCwWorld.y > ${above.toFixed(2)} && distance( vCwWorld.xz, vec2( ${at.map((v) => v.toFixed(2))} ) ) > ${from.toFixed(2)} )`;
    const vertexPBR = !!material.userData.vertexPBR,
      decal = material.userData.weatherProfile === "decal",
      glass = isGlassName(material.name);
    if (decal) material.polygonOffset = true, material.polygonOffsetFactor = material.polygonOffsetUnits = -1;
    if (glass) material.roughness = 0.19, material.metalness = 0.48, material.transmission = 0;
    material.envMapIntensity = glass ? 1.5 : decal ? 0.55 : 0.75;
    if (glass) return;
    const oldCompile = material.onBeforeCompile;
    const oldCache = material.customProgramCacheKey?.bind(material);
    material.onBeforeCompile = (shader) => {
      oldCompile?.call(material, shader, renderer);
      Object.assign(shader.uniforms, reflection.uniforms);
      shader.vertexShader = worldVaryings(
        shader.vertexShader,
        vertexPBR ? "attribute vec4 _pbr;varying vec2 vCwPbr;" : "",
        vertexPBR ? "vCwPbr=_pbr.xy;" : "",
      );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>
        #define SL_WINDOWLESS ${windowless}
        varying vec3 vCwWorld,vCwNormal;${vertexPBR ? "varying vec2 vCwPbr;" : ""}${mirrorUniformsGLSL}`)
        .replace("#include <opaque_fragment>", `const float cwRipple=0.;${mirrorPass("0.9")}
        #include <opaque_fragment>`);
      if (vertexPBR)
        shader.fragmentShader = shader.fragmentShader
          .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor*=vCwPbr.x;")
          .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor*=vCwPbr.y;");
    };
    material.customProgramCacheKey = () => `${oldCache?.() || ""}:campus-indoors${vertexPBR ? ":vpbr" : ""}`;
    material.needsUpdate = true;
  }
  function patchMaterial(material, isGround) {
    if (
      !material ||
      modifiedMaterials.has(material) ||
      !material.isMeshStandardMaterial
    )
      return;
    modifiedMaterials.add(material);
    if (material.userData.indoors) {
      patchIndoors(material);
      return;
    }
    const name = material.name || "";
    const authoredCoating = material.userData.weatherProfile === "coated";
    // Material-recipe paint: clean colour blocks with a shared panel detail map.
    // Rain only darkens and glosses it a little; no runoff streaks or grime.
    const recipePaint = material.userData.weatherProfile === "recipe";
    const paintedFacade =
      isPaintedFacadeName(name) &&
      !isGround &&
      !authoredCoating &&
      !recipePaint;
    // These surfaces already carry authored paint wear and label artwork.
    // Preserve their PBR maps; applying the legacy runoff would dirty them twice.
    if (material.userData.weatherProfile === "decal") {
      material.polygonOffset = true;
      material.polygonOffsetFactor = -1;
      material.polygonOffsetUnits = -1;
      material.envMapIntensity = 0.55;
      patchRoomsOnly(material);
      return;
    }
    if (isLeafName(name)) {
      material.roughness = 0.88;
      material.envMapIntensity = 0.45;
      return;
    }
    if (isGlassName(name)) {
      material.roughness = 0.19;
      material.metalness = 0.48;
      material.envMapIntensity = 1.5;
      material.transmission = 0;
      patchRoomsOnly(material);
      return;
    }
    material.envMapIntensity = isGround ? 1.5 : 0.75;
    // scripts/diet-map.mjs merged materials that differed only in colour, roughness and metalness.
    // The colour is a vertex colour; the other two ride in the _pbr attribute and multiply the
    // material's own factors, which the diet set to one.
    const vertexPBR = !!material.userData.vertexPBR;
    // The recipe's panel detail map laid on by position instead of UVs (the bunker:
    // src/world/campus-level.js finishBunker). `axis`/`across`: the frame the panels line up with.
    const panels = material.userData.panelDetail || null;
    // A material of the sealed hall, lit by the hall's own probe and never wet:
    // [ambient tint, ambient gain, reflection gain, reflection tint].
    const hall = material.userData.hallLight || null;
    const sunny = !!roomSun && !hall;
    const oldCompile = material.onBeforeCompile;
    const oldCache = material.customProgramCacheKey?.bind(material);
    material.onBeforeCompile = (shader) => {
      oldCompile?.call(material, shader, renderer);
      Object.assign(
        shader.uniforms,
        common,
        isGround ? reflection.uniforms : {},
        sunny ? roomSun.uniforms : {},
        panels
          ? {
              cwPanelMap: { value: panels.map },
              cwPanelFrame: { value: new THREE.Vector4(panels.axis[0], panels.axis[1], panels.across[0], panels.across[1]) },
              cwPanelTune: { value: new THREE.Vector3(1 / panels.tile, panels.gloss, panels.rough || 0) },
            }
          : {},
        hall ? { cwHall: { value: new THREE.Vector4(...hall) }, cwHallMirror: { value: material.userData.hallMirror ?? 0 } } : {},
      );
      shader.vertexShader = worldVaryings(
        shader.vertexShader,
        vertexPBR ? "attribute vec4 _pbr;varying vec2 vCwPbr;" : "",
        vertexPBR ? "vCwPbr=_pbr.xy;" : "",
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <common>",
        `#include <common>
        varying vec3 vCwWorld,vCwNormal;uniform float cwTime,cwWet,cwRain;uniform sampler2D cwField;uniform vec4 cwBounds;
        ${vertexPBR ? "varying vec2 vCwPbr;" : ""}
        ${panels ? "uniform sampler2D cwPanelMap;uniform vec4 cwPanelFrame;uniform vec3 cwPanelTune;" : ""}
        ${hall ? "uniform vec4 cwHall;uniform float cwHallMirror;" : ""}
        ${isGround ? mirrorUniformsGLSL : ""}
        ${noiseGLSL}${sunny ? roomSun.glsl : ""}`,
      );
      if (sunny) shader.fragmentShader = lightInRooms(shader.fragmentShader);
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        vec2 cwUV=(vCwWorld.xz-cwBounds.xy)/cwBounds.zw;
        vec4 cwGround=texture2D(cwField,clamp(cwUV,0.,1.));
        float cwSurfaceExposure=mix(cwGround.b,1.,step(cwGround.a+.1,vCwWorld.y));
        float cwExposure=${isGround ? "cwSurfaceExposure" : "smoothstep(-.8,-.05,normalize(vCwNormal).y) * mix(.6,1.,smoothstep(.1,.7,normalize(vCwNormal).y)) * mix(1.,cwGround.b,1.-smoothstep(3.,6.,vCwWorld.y-cwGround.r))"};
        float cwWetHere=${hall ? "0." : "cwWet*cwExposure"};
        float cwPool=cwPuddle(vCwWorld.xz)*cwWetHere;
        float cwGrain=cwNoise(vCwWorld.xz*42.);
        diffuseColor.rgb*=mix(1.,${isGround ? ".46" : recipePaint ? ".86" : ".72"},cwWetHere);
        ${
          panels
            ? `
          // floors and ceilings take the plan, walls take their run and the height
          vec3 cwPanelN=normalize(vCwNormal);
          vec2 cwPlan=vec2(dot(vCwWorld.xz,cwPanelFrame.xy),dot(vCwWorld.xz,cwPanelFrame.zw));
          vec2 cwPanelUV=abs(cwPanelN.y)>.7?cwPlan:
            vec2(abs(dot(cwPanelN.xz,cwPanelFrame.xy))>abs(dot(cwPanelN.xz,cwPanelFrame.zw))?cwPlan.y:cwPlan.x,vCwWorld.y);
          diffuseColor.rgb*=texture2D(cwPanelMap,cwPanelUV*cwPanelTune.x).rgb;
        `
            : ""
        }
        ${isGround ? "diffuseColor.rgb*=mix(.91,1.08,cwGrain);" : ""}
        ${
          hall
            ? ""
            : // The map's near-black paint and asphalt are darker than coal, and wet they took no light at
              // all: sun and shadow were the same black on them. Black things keep a little of their own.
              `diffuseColor.rgb+=${isGround ? "vec3(.078,.079,.082)" : "vec3(.024,.0248,.0265)"}*exp(-dot(diffuseColor.rgb,vec3(.3333))*22.);`
        }
        ${
          paintedFacade
            ? `
          vec3 cwWallN=normalize(vCwNormal);
          float cwWall=1.-smoothstep(.15,.6,abs(cwWallN.y));
          // Bands project along each façade, so runoff follows gravity on a
          // slanted wall without seams between its exported mesh batches.
          vec2 cwTangent=vec2(-cwWallN.z,cwWallN.x);
          float cwAlong=dot(vCwWorld.xz,cwTangent);
          float cwBroad=cwNoise(vec2(cwAlong*.8,vCwWorld.y*.12)+12.);
          float cwRun=cwNoise(vec2(cwAlong*6.4,vCwWorld.y*.27)+8.);
          float cwStreak=smoothstep(.39,.84,cwBroad*.56+cwRun*.44);
          diffuseColor.rgb*=1.-cwWall*(.035+cwStreak*mix(.19,.28,cwWet));
        `
            : ""
        }
      `,
      );
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        ${vertexPBR ? "roughnessFactor*=vCwPbr.x;" : ""}
        ${panels ? "roughnessFactor=max(roughnessFactor*cwPanelTune.y,cwPanelTune.z);" : ""}
        roughnessFactor=mix(roughnessFactor,${isGround ? ".24" : authoredCoating ? "max(.28,roughnessFactor*.82)" : recipePaint ? "max(.3,roughnessFactor*.8)" : ".47"},cwWetHere);
        ${isGround ? "roughnessFactor=mix(roughnessFactor,.065,cwPool);" : ""}`,
      );
      if (hall)
        shader.fragmentShader = "#define SL_OWN_LIGHT\n" + shader.fragmentShader.replace(
          "#include <lights_fragment_maps>",
          `#include <lights_fragment_maps>
        #if defined( USE_ENVMAP ) && defined( RE_IndirectDiffuse )
          iblIrradiance=mix(vec3(dot(iblIrradiance,vec3(.2126,.7152,.0722)))*vec3(.96,1.,1.06),iblIrradiance,cwHall.x)*cwHall.y;
        #endif
        #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
          radiance=mix(vec3(dot(radiance,vec3(.2126,.7152,.0722)))*vec3(.96,1.,1.06),radiance,cwHall.w)*cwHall.z;
        #endif`,
        );
      if (vertexPBR)
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <metalnessmap_fragment>",
          "#include <metalnessmap_fragment>\nmetalnessFactor*=vCwPbr.y;",
        );
      if (isGround)
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
        float cwRipple=sin(length(fract(vCwWorld.xz*.8)-.5)*62.-cwTime*11.)*.004*cwWetHere*cwRain;
        vec3 cwRippleWorld=vec3(cwRipple,0.,cwRipple*.73);
        normal=normalize(normal+mat3(viewMatrix)*cwRippleWorld);
      `,
        );
      if (isGround)
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <opaque_fragment>",
          `
${mirrorPass(hall ? "cwHallMirror" : null)}
        #include <opaque_fragment>`,
        );
    };
    material.customProgramCacheKey = () =>
      `${oldCache?.() || ""}:campus-weather-v6:${isGround ? "ground" : authoredCoating ? "coated" : recipePaint ? "recipe" : paintedFacade ? "paint" : "wall"}${vertexPBR ? ":vpbr" : ""}${panels ? ":panels" : ""}${hall ? ":hall" : ""}${sunny ? ":rooms" : ""}`;
    material.needsUpdate = true;
  }
  function applyMaterials(root) {
    groundTriangles = [];
    root.updateMatrixWorld(true);
    reflectionExcluded.clear();
    reflectionExcluded.add(rain);
    reflectionExcluded.add(splashes);
    const v0 = new THREE.Vector3(),
      v1 = new THREE.Vector3(),
      v2 = new THREE.Vector3(),
      cross = new THREE.Vector3(),
      edge = new THREE.Vector3();
    const instance = new THREE.Matrix4(),
      world = new THREE.Matrix4();
    const scenery = [];
    root.traverse((obj) => {
      if (!obj.isMesh) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) patchMaterial(m, isGroundMaterial(m));
      if (mats.some(isGroundMaterial)) reflectionExcluded.add(obj);
      else {
        let box = obj.userData.campusBounds;
        if (!box) {
          if (obj.isInstancedMesh) {
            if (!obj.boundingBox) obj.computeBoundingBox();
            box = obj.boundingBox.clone().applyMatrix4(obj.matrixWorld);
          } else {
            if (!obj.geometry.boundingBox) obj.geometry.computeBoundingBox();
            box = obj.geometry.boundingBox.clone().applyMatrix4(obj.matrixWorld);
          }
        }
        scenery.push({ mesh: obj, box, size: box.min.distanceTo(box.max) });
      }
      const geometry = obj.geometry,
        pos = geometry.attributes.position,
        index = geometry.index;
      if (!pos) return;
      const groups = geometry.groups.length
        ? geometry.groups
        : [
            {
              start: 0,
              count: index ? index.count : pos.count,
              materialIndex: 0,
            },
          ];
      const copies = obj.isInstancedMesh ? obj.count : 1;
      for (let copy = 0; copy < copies; copy++) {
        if (obj.isInstancedMesh) {
          obj.getMatrixAt(copy, instance);
          world.multiplyMatrices(obj.matrixWorld, instance);
        } else world.copy(obj.matrixWorld);
        for (const group of groups) {
          const mat = mats[group.materialIndex || 0];
          if (!isGroundMaterial(mat)) continue;
          const end = Math.min(
            group.start + group.count,
            index ? index.count : pos.count,
          );
          for (let i = group.start; i < end; i += 3) {
            v0.fromBufferAttribute(pos, index ? index.getX(i) : i).applyMatrix4(
              world,
            );
            v1.fromBufferAttribute(
              pos,
              index ? index.getX(i + 1) : i + 1,
            ).applyMatrix4(world);
            v2.fromBufferAttribute(
              pos,
              index ? index.getX(i + 2) : i + 2,
            ).applyMatrix4(world);
            cross.subVectors(v1, v0);
            edge.subVectors(v2, v0);
            cross.cross(edge).normalize();
            if (Math.abs(cross.y) < 0.75 || Math.min(v0.y, v1.y, v2.y) > 5)
              continue;
            groundTriangles.push([v0.clone(), v1.clone(), v2.clone()]);
          }
        }
      }
    });
    if (groundTriangles.length) {
      const b = new THREE.Box3();
      for (const tri of groundTriangles)
        for (const p of tri) b.expandByPoint(p);
      fieldBounds.set(
        b.min.x - 2,
        b.min.z - 2,
        b.max.x - b.min.x + 4,
        b.max.z - b.min.z + 4,
      );
    }
    reflection.setScenery(scenery);
    bakeField();
    return {
      groundTriangles: groundTriangles.length,
      materials: modifiedMaterials.size,
      shelters: shelters.length,
    };
  }
  function setRainy(enabled) {
    rainTarget =
      typeof enabled === "number"
        ? THREE.MathUtils.clamp(enabled, 0, 1)
        : Number(Boolean(enabled));
    rainy = rainTarget > 0.005;
    fog.density = rainy ? 0.0041 : 0.0021;
    fog.color.setHex(rainy ? 0x5c707a : 0x8a9ba4);
    if (sun) sun.intensity = rainy ? 4.8 : 5.7;
    day.sun = sun?.intensity ?? 0;
    day.density = fog.density;
    day.color.copy(fog.color);
    day.changed++;
    renderer.shadowMap.needsUpdate = true;
  }
  function setQuality(value) {
    quality = value;
    rainGeom.instanceCount =
      value === "low" ? 2400 : value === "high" ? 5600 : 4400;
    splashGeom.instanceCount =
      value === "low" ? 330 : value === "high" ? 800 : 650;
    reflection.setQuality(reflectionsEnabled ? value : "low");
  }
  function setReflections(enabled) {
    reflectionsEnabled = Boolean(enabled);
    reflection.setQuality(reflectionsEnabled ? quality : "low");
  }
  function fieldAt(x, z) {
    const px = Math.floor(((x - fieldBounds.x) / fieldBounds.z) * FIELD_SIZE),
      pz = Math.floor(((z - fieldBounds.y) / fieldBounds.w) * FIELD_SIZE);
    if (px < 0 || pz < 0 || px >= FIELD_SIZE || pz >= FIELD_SIZE) return null;
    const k = (pz * FIELD_SIZE + px) * 4;
    return {
      height: fieldData[k],
      valid: fieldData[k + 1],
      exposure: fieldData[k + 2],
      shelterTop: fieldData[k + 3],
    };
  }
  function update(dt, elapsed, position = camera.position) {
    if (disposed) return;
    time = Number.isFinite(elapsed) ? elapsed : time + Math.min(0.05, dt);
    rainStrength +=
      (rainTarget - rainStrength) * (1 - Math.exp(-Math.min(0.1, dt) * 3.2));
    wetness +=
      ((rainy ? 1 : 0.68) - wetness) *
      (1 - Math.exp(-Math.min(0.1, dt) * 0.62));
    common.cwTime.value = time;
    common.cwWet.value = wetness;
    common.cwRain.value = rainStrength;
    rainUniforms.uViewer.value.copy(position);
    rainUniforms.uRight.value
      .setFromMatrixColumn(camera.matrixWorld, 0)
      .normalize();
    rainUniforms.uRain.value = rainStrength;
    rain.visible = splashes.visible = rainStrength > 0.005;
  }
  function dispose() {
    disposed = true;
    scene.remove(rain, splashes);
    if (scene.fog === fog) scene.fog = previousFog;
    reflection.dispose();
    for (const r of resources) r.dispose();
    groundTriangles = [];
    modifiedMaterials.clear();
    reflectionExcluded.clear();
  }
  setShelters(initialShelters);
  setQuality(quality);
  return {
    update,
    applyMaterials,
    setRainy,
    setShelters,
    setQuality,
    setReflections,
    dispose,
    exposureAt,
    renderReflection: reflection.render,
    setReflectionPlane: reflection.setPlane,
    reflectionStats: reflection.stats,
    wetnessAt: (x, z) =>
      wetness * puddle(x, z) * (fieldAt(x, z)?.exposure ?? 1),
    groundAt: fieldAt,
    get rainy() {
      return rainy;
    },
    get wetness() {
      return wetness;
    },
    get rainStrength() {
      return rainStrength;
    },
    get shelterCount() {
      return shelters.length;
    },
    sun,
    sky,
    fog,
    day,
    field,
  };
}
