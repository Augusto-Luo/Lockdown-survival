const SCALES = { low: 0, balanced: 0.25, high: 0.4 };

// Render a shallow, local mirror at one elevation: the main pavement outdoors, where it shows in
// puddles, or a sealed floor indoors (setPlane), where the whole floor is polished. The clipping
// plane replaces the mirror camera's near plane; it needs no material variants.
// The pavement is the one ground level of the play area (tools/map/ground_level.py, Y0).
const PAVEMENT = 0.46;
export function createPuddleReflection(THREE, excluded, groundAt) {
  let planeY = PAVEMENT,
    interior = false;
  const camera = new THREE.PerspectiveCamera();
  const target = new THREE.WebGLRenderTarget(2, 2, {
    type: THREE.HalfFloatType,
    depthBuffer: true,
  });
  target.texture.name = "Local pavement reflection";
  const uniforms = {
    cwReflection: { value: target.texture },
    cwReflectionVP: { value: new THREE.Matrix4() },
    cwReflectionTexel: { value: new THREE.Vector2(0.5, 0.5) },
    cwReflectionWeight: { value: 0 },
    cwReflectionPlane: { value: PAVEMENT },
  };
  // Stands in for the picture while it is being painted. Outdoors and in the bunker what shows the
  // mirror is left out of it (`excluded`); the station's walls and floor are one mesh and are not, and
  // a picture cannot be read while it is drawn into: the driver drops the draw.
  const blank = new THREE.DataTexture(new Uint8Array(4), 1, 1);
  blank.needsUpdate = true;
  const eye = new THREE.Vector3(),
    forward = new THREE.Vector3(),
    up = new THREE.Vector3(),
    viewTarget = new THREE.Vector3();
  const normal = new THREE.Vector3(0, 1, 0),
    plane = new THREE.Plane(),
    clip = new THREE.Vector4(),
    q = new THREE.Vector4();
  const ray = new THREE.Vector3();
  const probeX = [-0.83, -0.29, 0.29, 0.83],
    probeY = [-0.92, -0.68, -0.37, -0.09, 0.18];
  const savedVisibility = [];
  // Static scenery with world bounds. The mirror is a few hundred pixels wide
  // and only ever seen in puddles, so it skips whatever cannot register there.
  let scenery = [],
    culled = 0;
  let scale = SCALES.balanced,
    frame = 0,
    rendered = 0,
    active = false;

  function setQuality(tier) {
    const next = SCALES[tier] ?? SCALES.balanced;
    if (next === scale) return;
    scale = next;
    active = false;
    uniforms.cwReflectionWeight.value = 0;
  }

  // Which floor the mirror stands on. `indoors`: a polished floor under a roof, mirrored all over,
  // so the ground field (rain exposure) is not asked and the picture is kept sharper and fresher.
  function setPlane(y = PAVEMENT, indoors = false) {
    if (y === planeY && indoors === interior) return;
    planeY = y;
    interior = indoors;
    uniforms.cwReflectionPlane.value = y;
    uniforms.cwReflectionWeight.value = 0;
    active = false;
  }

  function render(renderer, scene, source, { width, height, defer = false }) {
    if (
      !scale ||
      !source.isPerspectiveCamera ||
      !Number.isFinite(width) ||
      !Number.isFinite(height)
    )
      return false;
    source.getWorldPosition(eye);
    source.getWorldDirection(forward);
    // Only ground-level views can expose the designated reflection plane. A
    // conservative cone gate stops the mirror when inspecting roof/sky overhead.
    const bottomOfView =
      Math.asin(THREE.MathUtils.clamp(forward.y, -1, 1)) -
      THREE.MathUtils.degToRad(source.fov / 2);
    if (eye.y < planeY + 0.08 || eye.y > planeY + 9.6 || bottomOfView > -0.075) {
      uniforms.cwReflectionWeight.value = 0;
      active = false;
      return false;
    }
    // The mirror is redrawn every third frame on average. `defer` marks a frame that already pays
    // for another occasional pass (the sun's shadow map): the redraw then waits one frame, so the two
    // never land in the same frame and the slowest frame is the scene plus one of them, not both.
    // A polished floor fills the view, so indoors it is redrawn every other frame.
    const every = interior ? 2 : 3;
    if (active) {
      if (++frame < every || (defer && frame < every + 1)) return false;
      frame -= every;
    }
    if (groundAt && !interior) {
      // Probe the view's intersection with the designated pavement height.
      // The low-resolution field distinguishes real, exposed asphalt from
      // grass, shelter floors, missing terrain and pavement on another level.
      let pavement = false;
      for (const y of probeY) {
        for (const x of probeX) {
          ray.set(x, y, 0.5).unproject(source).sub(eye);
          if (ray.y >= -0.0001) continue;
          const t = (planeY - eye.y) / ray.y;
          if (t * t * ray.lengthSq() > 3600) continue;
          const g = groundAt(eye.x + ray.x * t, eye.z + ray.z * t);
          if (
            g?.valid &&
            g.exposure > 0.15 &&
            Math.abs(g.height - planeY) < 0.22
          ) {
            pavement = true;
            break;
          }
        }
        if (pavement) break;
      }
      if (!pavement) {
        uniforms.cwReflectionWeight.value = 0;
        active = false;
        return false;
      }
    }
    const size = interior ? Math.max(scale, 0.5) : scale;
    const w = Math.max(2, Math.round(width * size)),
      h = Math.max(2, Math.round(height * size));
    if (w !== target.width || h !== target.height) {
      target.setSize(w, h);
      uniforms.cwReflectionTexel.value.set(1 / w, 1 / h);
    }

    camera.fov = source.fov;
    camera.aspect = source.aspect;
    camera.zoom = source.zoom;
    camera.near = source.near;
    camera.far = Math.min(140, source.far);
    camera.layers.mask = source.layers.mask;
    camera.position.copy(eye);
    camera.position.y = 2 * planeY - eye.y;
    forward.y *= -1;
    up.setFromMatrixColumn(source.matrixWorld, 1).normalize();
    up.y *= -1;
    camera.up.copy(up);
    camera.lookAt(viewTarget.copy(camera.position).add(forward));
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();

    // (a hair over an even indoor floor: along the foot of a wall the picture would show what is behind it)
    plane
      .set(normal, -(planeY + (interior ? 0.002 : 0.017)))
      .applyMatrix4(camera.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    q.set(Math.sign(clip.x), Math.sign(clip.y), 1, 1).applyMatrix4(
      camera.projectionMatrixInverse,
    );
    const d = clip.dot(q);
    if (Math.abs(d) < 1e-6) {
      uniforms.cwReflectionWeight.value = 0;
      active = false;
      return false;
    }
    clip.multiplyScalar(2 / d);
    const e = camera.projectionMatrix.elements;
    e[2] = clip.x - e[3];
    e[6] = clip.y - e[7];
    e[10] = clip.z - e[11];
    e[14] = clip.w - e[15];
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

    const oldTarget = renderer.getRenderTarget(),
      oldToneMapping = renderer.toneMapping;
    const oldShadowUpdate = renderer.shadowMap.needsUpdate,
      oldShadowAutoUpdate = renderer.shadowMap.autoUpdate;
    savedVisibility.length = 0;
    for (const mesh of excluded) {
      savedVisibility.push(mesh, mesh.visible);
      mesh.visible = false;
    }
    culled = 0;
    for (const item of scenery) {
      const mesh = item.mesh;
      if (!mesh.visible) continue;
      const distance = item.box.distanceToPoint(eye);
      // Props beyond a short walk, mid-size blocks beyond the yard; skyline
      // sized masses stay so the horizon in the water keeps its shape.
      if (
        (item.size < 6 && distance > 22) ||
        (item.size < 45 && distance > 62) ||
        distance > 118
      ) {
        savedVisibility.push(mesh, true);
        mesh.visible = false;
        culled++;
      }
    }
    uniforms.cwReflection.value = blank;
    uniforms.cwReflectionWeight.value = 0;
    try {
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.shadowMap.needsUpdate = false;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, camera);
    } finally {
      uniforms.cwReflection.value = target.texture;
      renderer.setRenderTarget(oldTarget);
      renderer.toneMapping = oldToneMapping;
      renderer.shadowMap.needsUpdate = oldShadowUpdate;
      renderer.shadowMap.autoUpdate = oldShadowAutoUpdate;
      for (let i = 0; i < savedVisibility.length; i += 2)
        savedVisibility[i].visible = savedVisibility[i + 1];
      savedVisibility.length = 0;
    }
    uniforms.cwReflectionVP.value.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse,
    );
    uniforms.cwReflectionWeight.value = 1;
    if (!active) frame = 0;
    active = true;
    rendered++;
    return true;
  }
  function setScenery(list) {
    scenery = list || [];
  }
  return {
    uniforms,
    render,
    setPlane,
    setQuality,
    setScenery,
    dispose() {
      target.dispose();
      blank.dispose();
    },
    stats: () => ({
      enabled: scale > 0,
      active,
      plane: planeY,
      interior,
      frames: rendered,
      scenery: scenery.length,
      culled,
      width: target.width,
      height: target.height,
    }),
  };
}
