// The sun over the whole map.
//
// The map and the sun never move, so what stands between them is worked out once, when the level
// loads: one large depth picture of the map as the sun sees it. Every lit surface asks it for its
// shadow, wherever it stands. The sun's live shadow map (renderer.js) is left with what does move,
// people, crates and doors, and follows the camera.
//
// A shadow widens with the distance to whatever throws it: hard at the foot of a post, a metre and a
// half of falloff under a roof edge far above.
import {
  DataTexture,
  DepthTexture,
  DoubleSide,
  FloatType,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NearestFilter,
  NoBlending,
  OrthographicCamera,
  PlaneGeometry,
  RGFormat,
  RedFormat,
  Scene,
  ShaderMaterial,
  UnsignedIntType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from "../vendor/three-r180.js";
import { SKY_REACH_GLSL, SKY_TUNE, UNLIT_ROOMS, cutAway } from "./sky-reach.js";

const SIZE = { low: [4096, 2048], medium: [4096, 2048], high: [8192, 4096] };
const TAPS = { low: [8, 10], medium: [10, 16], high: [14, 24] }; // looking for what is in the way, softening
export const SOFT = 0.034; // metres of falloff to either side, per metre to the thing that throws the shadow
export const WIDEST = 1.5; // metres
const TILE = 8; // texels of the picture to one of `sure`

// Every lit material of the game's renderer: hands the picture over and switches the lookup on.
// Materials with an onBeforeCompile of their own call this from it.
let current = null;
export function underMapLight(shader, by) {
  current?.(shader, by);
}
MeshStandardMaterial.prototype.onBeforeCompile = underMapLight;

export function createMapLight({ renderer, direction, quality = "high" }) {
  const sun = direction.clone().normalize();
  const tier = SIZE[quality] ? quality : "high";
  const limit = renderer.capabilities?.maxTextureSize || 4096;
  const uniforms = {
    slSunMap: { value: null },
    slSunScale: { value: new Vector4(1, 1, 1, 0) }, // live shadow map -> this picture; w: is there one
    slSunShift: { value: new Vector3() },
    slSunSpan: { value: new Vector3(1, 1, 1) }, // metres across the picture and through its depth
    slSunTexel: { value: new Vector2(1, 1) }, // metres
    slSunSure: { value: null }, // see settle()
    // where in the live map anything moves (watch()): the map as it was then, in this picture's terms
    slMoving: { value: null },
    slMovingScale: { value: new Vector4(1, 1, 0, 0) }, // z: is there one
    slMovingShift: { value: new Vector2() },
    // the sky and the bounce (sky-reach.js)
    slSky: { value: null },
    slSkyLo: { value: new Vector4(0, 0, 0, 0) },
    slSkySize: { value: new Vector4(1, 1, 1, 1) },
    slSkyTune: { value: new Vector4(...SKY_TUNE) },
    slSkyDusk: { value: new Vector3(0, 1, 0) }, // see SKY_REACH_GLSL; set by dusk.js
    // rooms without a lamp or a window (setUnlit)
    slUnlitFrame: { value: Array.from({ length: UNLIT_ROOMS }, () => new Vector4()) },
    slUnlitPlan: { value: Array.from({ length: UNLIT_ROOMS }, () => new Vector4()) },
    slUnlitRise: { value: Array.from({ length: UNLIT_ROOMS }, () => new Vector3(0, 0, 1)) },
    slUnlitLo: { value: new Vector4(1e9, 1e9, 1e9, 0) },
    slUnlitHi: { value: new Vector4(-1e9, -1e9, -1e9, 0) },
  };
  const camera = new OrthographicCamera();
  const matrix = new Matrix4(); // world -> picture, 0..1
  let target = null;
  // Says "ask the picture itself" everywhere.
  const unsure = new DataTexture(new Float32Array([2, 0]), 1, 1, RGFormat, FloatType);
  unsure.needsUpdate = true;
  uniforms.slSunSure.value = unsure;
  let sure = null,
    rough = null; // the picture at a tile to the texel, for light in the air (postprocessing.js)

  // Look down the sun's rays at every point given: where the picture has to answer.
  function aim(points) {
    const middle = points.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(points.length);
    camera.position.copy(middle).addScaledVector(sun, 600);
    camera.lookAt(middle);
    camera.updateMatrixWorld(true);
    const inverse = new Matrix4().copy(camera.matrixWorld).invert(),
      lo = new Vector3(1e9, 1e9, 1e9),
      hi = new Vector3(-1e9, -1e9, -1e9),
      seen = new Vector3();
    for (const p of points) {
      seen.copy(p).applyMatrix4(inverse);
      lo.min(seen);
      hi.max(seen);
    }
    camera.left = lo.x - 1;
    camera.right = hi.x + 1;
    camera.bottom = lo.y - 1;
    camera.top = hi.y + 1;
    camera.near = 1; // whatever stands toward the sun, however far, throws its shadow
    camera.far = -lo.z + 2;
    camera.updateProjectionMatrix();
    camera.layers.enableAll();
    camera.updateMatrixWorld(true);
    matrix
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(camera.projectionMatrix)
      .multiply(camera.matrixWorldInverse);
    uniforms.slSunSpan.value.set(
      camera.right - camera.left,
      camera.top - camera.bottom,
      camera.far - camera.near,
    );
  }

  // Draws `root` once from the sun. `blocks(material)`: false for what lets the sun through (glass,
  // decals). `keeps(x, y, z)` in GLSL: false for parts of the map that throw no shadow.
  function bake(root, { points, blocks, keeps = "true" }) {
    aim(points);
    const [width, height] = SIZE[tier].map((n) => Math.min(n, limit));
    target?.depthTexture.dispose();
    target?.dispose();
    target = new WebGLRenderTarget(width, height, {
      format: RedFormat,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      generateMipmaps: false,
      depthTexture: new DepthTexture(width, height, UnsignedIntType),
    });
    target.depthTexture.minFilter = target.depthTexture.magFilter = NearestFilter;
    uniforms.slSunMap.value = target.depthTexture;
    uniforms.slSunTexel.value.set(
      uniforms.slSunSpan.value.x / width,
      uniforms.slSunSpan.value.y / height,
    );

    const flats = new Map();
    const flat = (material) => {
      const cut = material.alphaTest > 0 && material.map ? material : null;
      if (!flats.has(cut)) {
        const plain = new MeshBasicMaterial({ colorWrite: false, side: DoubleSide, fog: false });
        if (cut) ((plain.map = cut.map), (plain.alphaTest = cut.alphaTest));
        flats.set(cut, cutAway(plain, keeps));
      }
      return flats.get(cut);
    };
    const stage = new Scene();
    stage.children = [root]; // looked at from here without being taken out of the level
    stage.matrixWorldAutoUpdate = false;
    const shown = [];
    let casters = 0;
    root.traverse((object) => {
      if (!object.isMesh) return;
      shown.push([object, object.visible, object.material, object.receiveShadow]);
      const materials = [object.material].flat();
      object.visible = materials.some(blocks);
      object.material = Array.isArray(object.material) ? materials.map(flat) : flat(object.material);
      object.receiveShadow = false;
      if (object.visible) casters++;
    });
    const before = renderer.getRenderTarget(),
      autoClear = renderer.autoClear,
      shadows = renderer.shadowMap.needsUpdate;
    renderer.shadowMap.needsUpdate = false;
    renderer.setRenderTarget(target);
    renderer.autoClear = true;
    renderer.clear(true, true, true);
    renderer.render(stage, camera);
    renderer.autoClear = autoClear;
    renderer.shadowMap.needsUpdate = shadows;
    renderer.setRenderTarget(before);
    for (const [object, visible, material, receives] of shown) {
      object.visible = visible;
      object.material = material;
      object.receiveShadow = receives;
    }
    stage.children = [];
    for (const plain of flats.values()) plain.dispose();
    settle(width, height);
    uniforms.slSunScale.value.w = 1;
    return { casters, width, height, texel: uniforms.slSunTexel.value.toArray().map((m) => +m.toFixed(3)) };
  }

  // Most places are plainly in the sun or plainly out of it, and need no filtering. Small picture, a tile
  // of the large one to a texel: r, the farthest thing from the sun within reach of the widest shadow
  // edge (a surface well behind that is dark); g, 1 where all that the sun sees is free of shadow edges.
  function settle(width, height) {
    sure?.dispose();
    rough?.dispose();
    sure = rough = null;
    uniforms.slSunSure.value = unsure;
    if (!renderer.extensions?.has?.("EXT_color_buffer_float")) return;
    const texel = uniforms.slSunTexel.value,
      w = width / TILE,
      h = height / TILE;
    const plain = { minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false, depthBuffer: false };
    const free = new WebGLRenderTarget(width, height, { ...plain, format: RedFormat }),
      tiles = new WebGLRenderTarget(w, h, { ...plain, format: RGFormat, type: FloatType });
    sure = new WebGLRenderTarget(w, h, { ...plain, format: RGFormat, type: FloatType });
    rough = new WebGLRenderTarget(w, h, { ...plain, format: RedFormat, type: FloatType });
    const near = [Math.ceil(WIDEST / (texel.x * TILE)), Math.ceil(WIDEST / (texel.y * TILE))];
    const quad = new Mesh(new PlaneGeometry(2, 2)),
      screen = new Scene(),
      before = renderer.getRenderTarget(),
      autoClear = renderer.autoClear;
    quad.frustumCulled = false;
    screen.add(quad);
    renderer.autoClear = false;
    const pass = (into, main) => {
      quad.material = new ShaderMaterial({
        uniforms: { tDepth: { value: target.depthTexture }, tFree: { value: free.texture }, tTiles: { value: tiles.texture }, uSpan: uniforms.slSunSpan, uTexel: uniforms.slSunTexel },
        vertexShader: "void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }",
        fragmentShader: `uniform highp sampler2D tDepth, tFree, tTiles; uniform vec3 uSpan; uniform vec2 uTexel;
          float far_( ivec2 p ) { return texelFetch( tDepth, clamp( p, ivec2( 0 ), ivec2( ${width - 1}, ${height - 1} ) ), 0 ).r * uSpan.z; }
          void main() { ivec2 p = ivec2( gl_FragCoord.xy ); ${main} }`,
        blending: NoBlending, depthTest: false, depthWrite: false,
      });
      renderer.setRenderTarget(into);
      renderer.render(screen, camera);
      quad.material.dispose();
    };
    // the same question a surface asks (slSunPastMap), of whatever the sun sees at each texel
    pass(free, `
      float z = far_( p ), l = z - far_( p - ivec2( 1, 0 ) ), r = far_( p + ivec2( 1, 0 ) ) - z, d = z - far_( p - ivec2( 0, 1 ) ), u = far_( p + ivec2( 0, 1 ) ) - z;
      vec2 lean = clamp( vec2( abs( l ) < abs( r ) ? l : r, abs( d ) < abs( u ) ? d : u ) / uTexel, vec2( - 9.0 ), vec2( 9.0 ) );
      float here = z - 0.03 - dot( abs( lean ), uTexel ) * 0.6, turn = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) ) * 6.2831853, lit = 1.0;
      for ( int i = 0; i < 16; i ++ ) {
        float t = ( float( i ) + 0.5 ) / 16.0, r = ${WIDEST.toFixed(2)} * t * t, a = float( i ) * 2.39996323 + turn;
        vec2 o = r * vec2( cos( a ), sin( a ) );
        float gap = here + dot( o, lean ) - far_( p + ivec2( floor( o / uTexel + 0.5 ) ) );
        if ( gap > 0.0 && r <= gap * ${SOFT.toFixed(3)} + uTexel.x * 1.5 ) { lit = 0.0; break; }
      }
      gl_FragColor = vec4( lit );`);
    pass(tiles, `
      vec2 best = vec2( 0.0, 1.0 );
      for ( int y = 0; y < ${TILE}; y ++ ) for ( int x = 0; x < ${TILE}; x ++ ) {
        ivec2 q = p * ${TILE} + ivec2( x, y );
        best = vec2( max( best.x, texelFetch( tDepth, q, 0 ).r ), min( best.y, texelFetch( tFree, q, 0 ).r ) );
      }
      gl_FragColor = vec4( best, 0.0, 1.0 );`);
    pass(sure, `
      vec2 best = vec2( 0.0, 1.0 );
      for ( int y = - ${near[1]}; y <= ${near[1]}; y ++ ) for ( int x = - ${near[0]}; x <= ${near[0]}; x ++ ) {
        vec2 s = texelFetch( tTiles, clamp( p + ivec2( x, y ), ivec2( 0 ), ivec2( ${w - 1}, ${h - 1} ) ), 0 ).rg;
        best.x = max( best.x, s.x );
        if ( abs( x ) < 2 && abs( y ) < 2 ) best.y = min( best.y, s.y );
      }
      gl_FragColor = vec4( best, 0.0, 1.0 );`);
    pass(rough, `gl_FragColor = vec4( texelFetch( tDepth, p * ${TILE} + ${TILE / 2}, 0 ).r );`);
    renderer.setRenderTarget(before);
    renderer.autoClear = autoClear;
    quad.geometry.dispose();
    free.dispose();
    tiles.dispose();
    uniforms.slSunSure.value = sure.texture;
  }

  // The live map is empty nearly everywhere, and filtering it is as dear as any other shadow. Before it
  // is redrawn, a small picture is taken of where in it anything stands, with a margin for the width of
  // a shadow's edge and for a frame of movement; elsewhere surfaces do not look into it.
  const MARGIN = 0.95; // metres
  let watching = null;
  function watch(live, width, height) {
    const scale = uniforms.slSunScale.value,
      shift = uniforms.slSunShift.value;
    if (!live) return;
    const [w, h] = live.image ? [live.image.width, live.image.height] : [0, 0];
    if (!w || !(scale.w > 0.5)) return;
    if (watching?.w !== w) {
      watching?.dispose();
      const plain = { minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false, depthBuffer: false };
      const fine = new WebGLRenderTarget(w / 8, h / 8, { ...plain, format: RedFormat }),
        coarse = new WebGLRenderTarget(w / 32, h / 32, { ...plain, format: RedFormat });
      const make = (tex, main) =>
        new ShaderMaterial({
          uniforms: { tFrom: { value: tex } },
          vertexShader: "void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }",
          fragmentShader: `uniform highp sampler2D tFrom; void main() { ivec2 p = ivec2( gl_FragCoord.xy ); float any = 0.0; ${main} gl_FragColor = vec4( any ); }`,
          blending: NoBlending, depthTest: false, depthWrite: false,
        });
      // the live map packs its depth with the coarsest part in red: 1 is empty
      const first = make(live, "for ( int y = 0; y < 8; y += 2 ) for ( int x = 0; x < 8; x += 2 ) any = max( any, step( texelFetch( tFrom, p * 8 + ivec2( x, y ) + ( ( y >> 1 ) & 1 ), 0 ).r, 0.998 ) );");
      const nx = Math.ceil(MARGIN / ((width / w) * 8)),
        ny = Math.ceil(MARGIN / ((height / h) * 8));
      const second = make(fine.texture, `for ( int y = - ${ny}; y < ${4 + ny}; y ++ ) for ( int x = - ${nx}; x < ${4 + nx}; x ++ ) any = max( any, texelFetch( tFrom, clamp( p * 4 + ivec2( x, y ), ivec2( 0 ), ivec2( ${w / 8 - 1}, ${h / 8 - 1} ) ), 0 ).r );`);
      const quad = new Mesh(new PlaneGeometry(2, 2), first),
        screen = new Scene();
      quad.frustumCulled = false;
      screen.add(quad);
      watching = { w, fine, coarse, first, second, quad, screen,
        dispose() { for (const thing of [fine, coarse, first, second, quad.geometry]) thing.dispose(); } };
      uniforms.slMoving.value = coarse.texture;
    }
    const { fine, coarse, first, second, quad, screen } = watching;
    const before = renderer.getRenderTarget(),
      autoClear = renderer.autoClear,
      shadows = renderer.shadowMap.needsUpdate;
    renderer.shadowMap.needsUpdate = false;
    renderer.autoClear = false;
    first.uniforms.tFrom.value = live;
    for (const [material, into] of [[first, fine], [second, coarse]]) {
      quad.material = material;
      renderer.setRenderTarget(into);
      renderer.render(screen, camera);
    }
    renderer.setRenderTarget(before);
    renderer.autoClear = autoClear;
    renderer.shadowMap.needsUpdate = shadows;
    uniforms.slMovingScale.value.set(scale.x, scale.y, 1, 0);
    uniforms.slMovingShift.value.set(shift.x, shift.y);
  }

  // What reaches each place from the sky and off the sunlit walls (bakeSkyReach), or null for neither.
  let reach = null;
  function setSky(next) {
    reach?.texture.dispose();
    reach = next;
    uniforms.slSky.value = reach?.texture ?? null;
    uniforms.slSkyLo.value.w = reach ? 1 : 0;
    if (!reach) return;
    uniforms.slSkyLo.value.set(...reach.lo.toArray(), 1);
    uniforms.slSkySize.value.set(...reach.size.toArray(), reach.layers);
  }

  // Boxes that get the light of day only as far as it truly reaches them: { at, along } a turned frame
  // on the map (x, z), x / z / y the extent in it, `open` metres over which its far x end gives way.
  function setUnlit(rooms) {
    if (rooms.length > UNLIT_ROOMS) throw new Error(`map light: ${rooms.length} unlit rooms, ${UNLIT_ROOMS} at most`);
    const lo = uniforms.slUnlitLo.value.set(1e9, 1e9, 1e9, 0),
      hi = uniforms.slUnlitHi.value.set(-1e9, -1e9, -1e9, 0);
    for (const [i, { at, along, x, z, y, open = 0.25 }] of rooms.entries()) {
      const n = Math.hypot(...along), ax = along[0] / n, az = along[1] / n;
      uniforms.slUnlitFrame.value[i].set(...at, ax, az);
      uniforms.slUnlitPlan.value[i].set(...x, ...z);
      uniforms.slUnlitRise.value[i].set(...y, open);
      for (const u of x) for (const v of z) {
        const wx = at[0] + ax * u - az * v, wz = at[1] + az * u + ax * v;
        lo.set(Math.min(lo.x, wx), Math.min(lo.y, y[0]), Math.min(lo.z, wz), 0);
        hi.set(Math.max(hi.x, wx), Math.max(hi.y, y[1]), Math.max(hi.z, wz), 0);
      }
    }
  }

  // The live shadow map looks the same way, so a point in it is a point in the picture, scaled and
  // shifted: materials carry one shadow coordinate for both. Told whenever the live map has moved.
  const between = new Matrix4();
  function follow(live) {
    const e = between.copy(live).invert().premultiply(matrix).elements;
    const scale = uniforms.slSunScale.value;
    scale.set(e[0], e[5], e[10], scale.w);
    uniforms.slSunShift.value.set(e[12], e[13], e[14]);
  }

  const [search, soften] = TAPS[tier];
  const glsl = `
uniform highp sampler2D slSunMap;
uniform highp sampler2D slSunSure;
uniform sampler2D slMoving;
uniform vec4 slSunScale, slMovingScale;
uniform vec3 slSunShift, slSunSpan;
uniform vec2 slSunTexel, slMovingShift;
// does anything that moves stand near this point's ray to the sun
bool slAnyMoving( vec3 live ) {
	if ( slMovingScale.z < 0.5 ) return true;
	vec2 at = ( live.xy * slSunScale.xy + slSunShift.xy - slMovingShift ) / slMovingScale.xy;
	return at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0 || texture2D( slMoving, at ).r > 0.5;
}
// 1: the sun reaches this point past the map, 0: something stands in between
float slSunPastMap( vec3 live, vec3 liveX, vec3 liveY ) {
	if ( slSunScale.w < 0.5 ) return 1.0;
	vec3 at = live * slSunScale.xyz + slSunShift;
	vec3 dx = liveX * slSunScale.xyz * slSunSpan, dy = liveY * slSunScale.xyz * slSunSpan;
	if ( at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0 || at.z > 1.0 ) return 1.0;
	// how fast this surface recedes from the sun across the picture, metres per metre: a neighbour in
	// the picture stands in the way only if it is in front of the surface carried on that far
	float det = dx.x * dy.y - dx.y * dy.x;
	vec2 lean = abs( det ) > 1e-12 ? vec2( dy.y * dx.z - dx.y * dy.z, dx.x * dy.z - dy.x * dx.z ) / det : vec2( 0.0 );
	lean = clamp( lean, vec2( - 9.0 ), vec2( 9.0 ) );
	float here = at.z * slSunSpan.z - 0.03 - dot( abs( lean ), slSunTexel ) * 0.6;
	vec2 sure = texture2D( slSunSure, at.xy ).rg;
	if ( here - dot( abs( lean ), vec2( ${WIDEST.toFixed(2)} ) ) > sure.r * slSunSpan.z ) return 0.0;
	if ( sure.g > 0.5 && abs( here - texture2D( slSunMap, at.xy ).r * slSunSpan.z ) < 0.25 ) return 1.0;
	float turn = slIGN( gl_FragCoord.xy ) * 6.2831853;
	float gaps = 0.0, found = 0.0;
	for ( int i = 0; i < ${search}; i ++ ) {
		// close together in the middle, so a railing by the foot is found as well as a roof edge
		float t = ( float( i ) + 0.5 ) / ${search}.0, r = ${WIDEST.toFixed(2)} * t * t, a = float( i ) * 2.39996323 + turn;
		vec2 o = r * vec2( cos( a ), sin( a ) );
		float gap = here + dot( o, lean ) - texture2D( slSunMap, at.xy + o / slSunSpan.xy ).r * slSunSpan.z;
		// something near counts only if it is near the ray: the sun is this wide and no wider
		if ( gap > 0.0 && r <= gap * ${SOFT.toFixed(3)} + slSunTexel.x * 1.5 ) { gaps += gap; found += 1.0; }
	}
	if ( found < 0.5 ) return 1.0;
	if ( found > ${search}.0 - 0.5 ) return 0.0;
	float wide = clamp( gaps / found * ${SOFT.toFixed(3)}, slSunTexel.x * 1.25, ${WIDEST.toFixed(2)} );
	float lit = 0.0;
	for ( int i = 0; i < ${soften}; i ++ ) {
		vec2 o = slVogel( i, ${soften}, turn + 1.7 ) * wide;
		lit += step( here + dot( o, lean ), texture2D( slSunMap, at.xy + o / slSunSpan.xy ).r * slSunSpan.z );
	}
	return lit / ${soften}.0;
}
`;

  current = (shader, by) => {
    if (by && by !== renderer) return;
    Object.assign(shader.uniforms, uniforms);
    if (!shader.fragmentShader.startsWith("#define SL_MAP_LIGHT"))
      shader.fragmentShader = "#define SL_MAP_LIGHT\n" + shader.fragmentShader;
  };

  return {
    uniforms,
    matrix,
    glsl: { sun: glsl, sky: SKY_REACH_GLSL },
    bake,
    aim,
    follow,
    watch,
    setSky,
    setUnlit,
    get rough() {
      return rough?.texture ?? uniforms.slSunMap.value;
    },
    get ready() {
      return uniforms.slSunScale.value.w > 0.5;
    },
    dispose() {
      setSky(null);
      sure?.dispose();
      rough?.dispose();
      unsure.dispose();
      watching?.dispose();
      target?.depthTexture.dispose();
      target?.dispose();
    },
  };
}
