// Sunlight inside rooms that lie outside the sun's live shadow map.
//
// The map and the sun never move, so one depth picture taken from the sun when the level loads is
// enough: nothing is drawn again during play. It is consulted only inside the listed rooms, where walls
// and roofs then keep the sun out and doors and windows let it in; everything outdoors stays as it was.
// The evening sky's reflection is held back in there too: a deck under a roof does not mirror the sunset.

export function createRoomSun({ THREE, renderer, rooms, direction, size = [4096, 2048] }) {
  const sun = direction.clone().normalize();
  const limit = renderer.capabilities?.maxTextureSize || 4096;
  const width = Math.min(size[0], limit),
    height = Math.min(size[1], limit);

  // the rooms' corners, on the map and as the sun sees them
  const corners = [];
  for (const room of rooms) {
    const n = Math.hypot(...room.along),
      ax = room.along[0] / n,
      az = room.along[1] / n;
    for (const x of room.x)
      for (const z of room.z)
        for (const y of room.y)
          corners.push(new THREE.Vector3(room.at[0] + ax * x - az * z, y, room.at[1] + az * x + ax * z));
  }
  const bounds = new THREE.Box3().setFromPoints(corners);
  const camera = new THREE.OrthographicCamera();
  const middle = bounds.getCenter(new THREE.Vector3());
  camera.position.copy(middle).addScaledVector(sun, 400);
  camera.lookAt(middle);
  camera.updateMatrixWorld(true);
  const seen = new THREE.Box3().setFromPoints(corners.map((p) => p.clone().applyMatrix4(camera.matrixWorldInverse.copy(camera.matrixWorld).invert())));
  camera.left = seen.min.x - 1;
  camera.right = seen.max.x + 1;
  camera.bottom = seen.min.y - 1;
  camera.top = seen.max.y + 1;
  camera.near = 1; // whatever stands toward the sun, however far, throws its shadow
  camera.far = -seen.min.z + 2;
  camera.updateProjectionMatrix();
  camera.layers.enableAll();

  const target = new THREE.WebGLRenderTarget(width, height, {
    format: THREE.RedFormat,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
    depthTexture: new THREE.DepthTexture(width, height, THREE.UnsignedIntType),
  });
  target.depthTexture.minFilter = target.depthTexture.magFilter = THREE.NearestFilter;

  const uniforms = {
    cwSunMap: { value: target.depthTexture },
    cwSunVP: { value: new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse) },
    cwSunDir: { value: sun },
    // metres across the picture and through its depth
    cwSunSpan: { value: new THREE.Vector3(camera.right - camera.left, camera.top - camera.bottom, camera.far - camera.near) },
    cwRoomLo: { value: bounds.min },
    cwRoomHi: { value: bounds.max },
    cwRoomFrame: {
      value: rooms.map((r) => {
        const n = Math.hypot(...r.along);
        return new THREE.Vector4(r.at[0], r.at[1], r.along[0] / n, r.along[1] / n);
      }),
    },
    cwRoomPlan: { value: rooms.map((r) => new THREE.Vector4(r.x[0], r.x[1], r.z[0], r.z[1])) },
    cwRoomRise: { value: rooms.map((r) => new THREE.Vector2(...r.y)) },
  };

  const glsl = `
    uniform sampler2D cwSunMap;uniform mat4 cwSunVP;uniform vec3 cwSunDir,cwSunSpan,cwRoomLo,cwRoomHi;
    uniform vec4 cwRoomFrame[${rooms.length}],cwRoomPlan[${rooms.length}];uniform vec2 cwRoomRise[${rooms.length}];
    bool cwInRoom(vec3 p){
      if(any(lessThan(p,cwRoomLo))||any(greaterThan(p,cwRoomHi)))return false;
      for(int i=0;i<${rooms.length};i++){
        vec4 f=cwRoomFrame[i],b=cwRoomPlan[i];vec2 d=p.xz-f.xy;
        vec2 q=vec2(dot(d,f.zw),d.y*f.z-d.x*f.w);
        if(p.y>cwRoomRise[i].x&&p.y<cwRoomRise[i].y&&q.x>b.x&&q.x<b.y&&q.y>b.z&&q.y<b.w)return true;
      }
      return false;
    }
    float cwIndoors=0.; // set by cwRoomSun
    // 1: the sun reaches this point (or it is outdoors), 0: something stands in between
    float cwRoomSun(vec3 p,vec3 n){
      if(!cwInRoom(p))return 1.;
      cwIndoors=1.;
      float facing=dot(n,cwSunDir);
      if(facing<-.15)return 0.; // turned away: no sun to weigh (a normal map leans a surface less than this)
      p+=n*(facing<0.?-.05:.05);
      vec3 s=(cwSunVP*vec4(p,1.)).xyz*.5+.5;
      float phi=6.2831853*fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))),lit=0.;
      for(int i=0;i<8;i++){
        // from the rim inward; three that agree settle it, only a shadow's edge takes all eight
        float r=sqrt((7.5-float(i))/8.)*.07,a=float(i)*2.39996323+phi;
        lit+=step(s.z-.09/cwSunSpan.z,texture2D(cwSunMap,s.xy+vec2(cos(a),sin(a))*r/cwSunSpan.xy).r);
        if(i==2&&(lit<.5||lit>2.5))return lit>1.?1.:0.;
      }
      return lit*.125;
    }`;

  // The depth picture. `blocks(material)`: false for what lets the sun through (glass, decals).
  function render(root, blocks) {
    const flat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, fog: false });
    const stage = new THREE.Scene();
    stage.children = [root]; // looked at from here without being taken out of the level
    stage.overrideMaterial = flat;
    stage.matrixWorldAutoUpdate = false;
    const shown = [];
    let casters = 0;
    root.traverse((object) => {
      if (!object.isMesh) return;
      shown.push([object, object.visible]);
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      object.visible = materials.some(blocks);
      if (object.visible) casters++;
    });
    const before = renderer.getRenderTarget(),
      autoClear = renderer.autoClear;
    renderer.setRenderTarget(target);
    renderer.autoClear = true;
    renderer.clear(true, true, true);
    renderer.render(stage, camera);
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(before);
    for (const [object, visible] of shown) object.visible = visible;
    stage.children = [];
    flat.dispose();
    return { casters, width, height };
  }

  return {
    uniforms,
    glsl,
    render,
    dispose() {
      target.depthTexture.dispose();
      target.dispose();
    },
  };
}
