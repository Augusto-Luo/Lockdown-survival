import { Matrix4, ShaderChunk, Vector3 } from "../vendor/three-r180.js";
import { SUN_LIGHT } from "../core/config.js";

var SHADOW_SHADER_MARKER = "// SALTLINE_SHADOW";

var xf = null;

function Gy(i, e, t, n, s, direction = SUN_LIGHT.dir) {
  let o = direction.clone().normalize(),
    r = e.clone().add(t).multiplyScalar(0.5);
  (i.target.position.copy(r),
    i.position.copy(r).addScaledVector(o, 200),
    i.updateMatrixWorld(!0),
    i.target.updateMatrixWorld(!0));
  let a = new Matrix4().lookAt(i.position, r, new Vector3(0, 1, 0));
  (a.setPosition(i.position), a.invert());
  let l = new Vector3(),
    c = 1 / 0,
    u = -1 / 0,
    h = 1 / 0,
    f = -1 / 0,
    p = 1 / 0,
    d = -1 / 0,
    v = (y, b, m) => {
      for (let A = 0; A < 8; A++)
        (l
          .set(A & 1 ? b.x : y.x, A & 2 ? b.y : y.y, A & 4 ? b.z : y.z)
          .applyMatrix4(a),
          m(l));
    };
  (v(e, t, (y) => {
    ((c = Math.min(c, y.x)),
      (u = Math.max(u, y.x)),
      (h = Math.min(h, y.y)),
      (f = Math.max(f, y.y)),
      (p = Math.min(p, -y.z)),
      (d = Math.max(d, -y.z)));
  }),
    v(n, s, (y) => {
      p = Math.min(p, -y.z);
    }));
  let g = i.shadow.camera,
    x = 1;
  return (
    (g.left = c - x),
    (g.right = u + x),
    (g.bottom = h - x),
    (g.top = f + x),
    (g.near = Math.max(1, p - 4)),
    (g.far = d + 4),
    g.updateProjectionMatrix(),
    {
      width: g.right - g.left,
      height: g.top - g.bottom,
      depth: g.far - g.near,
    }
  );
}

// `past`: GLSL of the sun past the map itself and of the sky's share (map-light.js).
function installSoftShadows(i, { taps: e = 16, searchTaps: t = 8, past = null } = {}) {
  let n = ShaderChunk.shadowmap_pars_fragment;
  xf === null && (xf = n);
  let s = xf,
    o = s.indexOf("float getShadow("),
    r = s.indexOf("vec2 cubeToUV"),
    a = s.lastIndexOf("// cubeToUV()", r);
  if ((a < o && (a = r), o < 0 || r < 0 || r < o))
    return (
      console.warn(
        "[render] soft shadows: unexpected Three shader chunk layout, keeping stock PCF",
      ),
      !1
    );
  let l = `
	${SHADOW_SHADER_MARKER}
	const vec2 SL_FRUSTUM = vec2( ${i.width.toFixed(3)}, ${i.height.toFixed(3)} );   // metres across the shadow map
	const float SL_DEPTH = ${i.depth.toFixed(3)};                                       // metres across the depth range
	float slIGN( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
	vec2 slVogel( int i, int n, float phi ) {
		float r = sqrt( ( float( i ) + 0.5 ) / float( n ) );
		float th = float( i ) * 2.39996323 + phi;
		return r * vec2( cos( th ), sin( th ) );
	}
	// sc: where in the map; dx, dy: how that changes to the next pixel (taken by the caller, outside any branch)
	float slSoftShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowBias, float shadowRadius, vec3 sc, vec3 dx, vec3 dy ) {
		bool inFrustum = sc.x >= 0.0 && sc.x <= 1.0 && sc.y >= 0.0 && sc.y <= 1.0;
		if ( ! ( inFrustum && sc.z <= 1.0 ) ) return 1.0;
		// receiver plane depth bias: depth gradient of the receiver in shadow-map uv space
		float det = dx.x * dy.y - dx.y * dy.x;
		vec2 dz = vec2( 0.0 );
		if ( abs( det ) > 1e-12 ) dz = vec2( dy.y * dx.z - dx.y * dy.z, dx.x * dy.z - dy.x * dx.z ) / det;
		vec2 texel = 1.0 / shadowMapSize;
		float maxSlope = 0.0030 / max( texel.x, texel.y );      // never bias more than ~0.6 m per kernel
		dz = clamp( dz, vec2( - maxSlope ), vec2( maxSlope ) );
		float zr = sc.z + shadowBias - ( abs( dz.x ) * texel.x + abs( dz.y ) * texel.y ) * 0.35;
		float phi = slIGN( gl_FragCoord.xy ) * 6.2831853;
		// --- blocker search ---
		vec2 searchR = ( 0.55 * shadowRadius ) / SL_FRUSTUM;     // metres -> uv
		float blk = 0.0, nb = 0.0;
		for ( int i = 0; i < ${t}; i ++ ) {
			vec2 o = slVogel( i, ${t}, phi ) * searchR;
			float d = unpackRGBAToDepth( texture2D( shadowMap, sc.xy + o ) );
			float z = zr + dot( o, dz );
			if ( d < z ) { blk += d; nb += 1.0; }
		}
		if ( nb < 0.5 ) return 1.0;
		float avg = blk / nb;
		// --- penumbra: grows with blocker distance (sun half-angle scaled up for look) ---
		float distM = max( zr - avg, 0.0 ) * SL_DEPTH;
		float penM = clamp( distM * 0.022 * shadowRadius, 0.012 * shadowRadius, 0.60 * shadowRadius );
		vec2 filtR = max( vec2( penM ) / SL_FRUSTUM, texel * 1.25 );
		float lit = 0.0;
		for ( int i = 0; i < ${e}; i ++ ) {
			vec2 o = slVogel( i, ${e}, phi + 1.7 ) * filtR;
			float d = unpackRGBAToDepth( texture2D( shadowMap, sc.xy + o ) );
			lit += step( zr + dot( o, dz ), d );
		}
		lit /= float( ${e} );
		// fade to lit at the very edge of the map so the frustum border never shows
		vec2 e = min( sc.xy, 1.0 - sc.xy );
		return mix( 1.0, lit, smoothstep( 0.0, 0.02, min( e.x, e.y ) ) );
	}
	float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
		vec3 sc = shadowCoord.xyz / shadowCoord.w;
		return mix( 1.0, slSoftShadow( shadowMap, shadowMapSize, shadowBias, shadowRadius, sc, dFdx( sc ), dFdy( sc ) ), shadowIntensity );
	}
	#ifdef SL_MAP_LIGHT
	${past?.sun ?? ""}
	#endif

	`;
  ShaderChunk.shadowmap_pars_fragment = s.slice(0, o) + l + s.slice(a);
  // outside the chunk's own #ifdef: the weapon in the hand has the sky but no sun
  if (past) ShaderChunk.shadowmap_pars_fragment += `\n#ifdef SL_MAP_LIGHT\n${past.sky}\n#endif\n`;
  if (past) sunPastMap();
  return !0;
}

// The sun's line of the light loop: the map first, then, where it lets the sun through, what moves.
// A surface turned away from the sun asks neither.
var stockLights = null,
  stockMaps = null;
function sunPastMap() {
  // the sky's light: as much of it as reaches the place, and what the sunlit walls around throw back
  stockMaps ??= ShaderChunk.lights_fragment_maps;
  ShaderChunk.lights_fragment_maps = `${stockMaps}
	#if defined( SL_MAP_LIGHT ) && defined( USE_ENVMAP ) && defined( RE_IndirectDiffuse ) && defined( RE_IndirectSpecular )
	{
		vec3 slThrown;
		vec2 slShare = slSkyReach( vViewPosition, nonPerturbedNormal, geometryNormal, geometryViewDir, slThrown );
		iblIrradiance = iblIrradiance * slShare.x + slThrown;
		radiance *= slShare.y;
		clearcoatRadiance *= slShare.y;
	}
	#endif
`;
  stockLights ??= ShaderChunk.lights_fragment_begin;
  const line =
    /directLight\.color \*= \( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap\[ i \], (directionalLightShadow\.shadowMapSize), directionalLightShadow\.shadowIntensity, (directionalLightShadow\.shadowBias), (directionalLightShadow\.shadowRadius), vDirectionalShadowCoord\[ i \] \) : 1\.0;/;
  if (!line.test(stockLights)) {
    console.warn("[render] map light: unexpected Three light chunk layout");
    return;
  }
  ShaderChunk.lights_fragment_begin = stockLights.replace(
    line,
    (stock, size, bias, radius) => `
		#ifdef SL_MAP_LIGHT
		{
			vec3 slAt = vDirectionalShadowCoord[ i ].xyz, slX = dFdx( slAt ), slY = dFdy( slAt );
			if ( directLight.color.r <= 0.0 ) directLight.visible = false; // the sun has set (dusk.js)
			#ifdef SL_WINDOWLESS
			// a room without a window: the picture's grain lets a line of sun in where wall and floor meet
			else if ( SL_WINDOWLESS ) directLight.visible = false;
			#endif
			else if ( receiveShadow && directLight.visible && dot( geometryNormal, directLight.direction ) > 0.0 ) {
				float slLit = slSunPastMap( slAt, slX, slY );
				if ( slLit > 0.0 && slAnyMoving( slAt ) ) slLit = min( slLit, slSoftShadow( directionalShadowMap[ i ], ${size}, ${bias}, ${radius}, slAt, slX, slY ) );
				directLight.color *= slLit;
				directLight.visible = slLit > 0.0;
			}
		}
		#else
		${stock}
		#endif`,
  );
}

function Xy() {
  xf !== null && (ShaderChunk.shadowmap_pars_fragment = xf);
  stockLights !== null && (ShaderChunk.lights_fragment_begin = stockLights);
  stockMaps !== null && (ShaderChunk.lights_fragment_maps = stockMaps);
}

var Yy = SHADOW_SHADER_MARKER;

// The live map of what moves: a box around the camera, the greater part of it ahead. It moves in whole
// texels, so the edges of a shadow do not crawl as one walks. `reach`: metres to either side.
const LIVE = { reach: 46, ahead: 26, below: 14, above: 30, toward: 150, beyond: 70 };
function followSun(light, direction) {
  const sun = direction.clone().normalize(),
    shadow = light.shadow,
    box = shadow.camera,
    tall = LIVE.reach * sun.y + LIVE.above * Math.hypot(sun.x, sun.z);
  const right = new Vector3(0, 1, 0).cross(sun).normalize(),
    up = sun.clone().cross(right);
  box.left = -LIVE.reach;
  box.right = LIVE.reach;
  box.bottom = -(LIVE.reach * sun.y + LIVE.below * Math.hypot(sun.x, sun.z));
  box.top = tall;
  box.near = 1;
  box.far = LIVE.toward + LIVE.beyond;
  box.updateProjectionMatrix();
  const at = new Vector3(),
    ahead = new Vector3();
  const size = { width: box.right - box.left, height: box.top - box.bottom, depth: box.far - box.near };
  return {
    ...size,
    move(camera) {
      camera.getWorldDirection(ahead).setY(0);
      if (ahead.lengthSq() > 1e-6) ahead.normalize();
      at.setFromMatrixPosition(camera.matrixWorld).addScaledVector(ahead, LIVE.ahead);
      const stepX = size.width / shadow.mapSize.x,
        stepY = size.height / shadow.mapSize.y;
      const x = Math.round(at.dot(right) / stepX) * stepX,
        y = Math.round(at.dot(up) / stepY) * stepY,
        z = at.dot(sun);
      at.set(0, 0, 0).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(sun, z);
      light.target.position.copy(at);
      light.position.copy(at).addScaledVector(sun, LIVE.toward);
      light.updateMatrixWorld(true);
      light.target.updateMatrixWorld(true);
      shadow.updateMatrices(light);
      return shadow.matrix;
    },
  };
}

export { Gy, followSun, installSoftShadows, Xy, Yy, SHADOW_SHADER_MARKER };
