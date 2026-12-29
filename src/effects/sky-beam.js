// The light over a beacon that has been started: one thin upright strip from its lamp into the sky,
// always turned to the eye, to be seen from the far side of the map over every roof. It is thinner than
// the light a squad leaves in (ascent.js) and pulses run up it, one with every beat of the beacon: from
// afar that is what tells one that is still running from one that is through.
// Made up front, like the other: nothing is built or compiled at the moment it is needed.
import { AdditiveBlending, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, ShaderMaterial } from "../vendor/three-r180.js";

export const BEAM = {
  height: 460, // metres: past the top of the view from anywhere on the map
  // Half the strip, soft edge and all, in metres: beside it, for every metre further off (so that it
  // is never thinner than a few pixels), and at the most. About half of that is there to be seen.
  wide: [1.15, 0.007, 2.8],
  // How strong it is. Far more than one: the haze takes most of what comes from behind it, and the
  // light of a low sun is in the same air.
  level: 7,
  near: [8, 45, 0.07], // metres from it between which it comes to full strength, and the share it has beside it
  gap: 58, // metres from one pulse to the next
};

const clamp01 = (x) => Math.min(1, Math.max(0, x));

export function createSkyBeam(stage) {
  const geometry = new BufferGeometry().setIndex([0, 1, 2, 0, 2, 3]);
  geometry.setAttribute("position", new Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
  const uniforms = {
    colour: { value: new Color(0xffffff) }, level: { value: 0 }, high: { value: BEAM.height }, phase: { value: 0 },
  };
  const [least, perMetre, most] = BEAM.wide.map((x) => x.toFixed(4));
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: `
      uniform float high;
      varying vec2 vAt;
      void main() {
        vec3 foot = modelMatrix[3].xyz;
        vec2 look = cameraPosition.xz - foot.xz;
        float away = max(length(look), 1e-3);
        float wide = min(${most}, ${least} + ${perMetre} * away);
        vec3 world = foot + vec3(look.y, 0.0, -look.x) / away * position.x * wide;
        world.y += position.y * high;
        vAt = vec2(position.x, position.y * high);
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 colour;
      uniform float level, high, phase;
      varying vec2 vAt;
      void main() {
        float side = vAt.x * vAt.x, up = vAt.y / high;
        float core = exp(-side * 42.0), halo = max(0.0, exp(-side * 6.5) - 0.0016);
        // a pulse: a sharp head on its way up, and what it drags behind it
        float behind = fract(phase - vAt.y / ${BEAM.gap.toFixed(1)});
        float pulse = exp(-behind * 5.0) * smoothstep(0.0, 0.03, behind);
        float light = smoothstep(0.0, 1.2, vAt.y) * (1.0 - smoothstep(0.45, 1.0, up)) * (0.4 + 1.3 * pulse);
        vec3 tint = mix(colour, vec3(1.0), 0.45 * core);
        gl_FragColor = vec4(tint * (light * level * (0.75 * core + 0.3 * halo)), 1.0);
        #include <colorspace_fragment>
      }`,
    transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, fog: false, toneMapped: false,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = "sky-beam";
  mesh.frustumCulled = false; // the shader puts it where it is
  mesh.visible = false;
  stage.add(mesh);
  let phase = 0, shown = 0;

  return {
    mesh,
    /**
     * One frame of it. at: the lamp; running: whether the beacon is; age: seconds since it was started;
     * period: seconds from one beat to the next; away: metres from it to the eye.
     */
    update(dt, { at, colour, running, age = 0, period = 1.25, away = Infinity }) {
      shown = running ? 1 : Math.max(0, shown - dt / 0.35); // it goes out as the other light comes
      mesh.visible = shown > 0;
      if (!mesh.visible) return;
      phase = running && age < dt * 1.5 ? 0 : (phase + dt / period) % 1;
      mesh.position.set(at.x, at.y, at.z);
      uniforms.colour.value.setHex(colour);
      uniforms.phase.value = phase;
      if (running) uniforms.high.value = Math.max(1, BEAM.height * (1 - Math.exp(-age * 3.2))); // up out of the lamp
      const [from, to, beside] = BEAM.near, k = clamp01((away - from) / (to - from));
      uniforms.level.value = BEAM.level * shown * (beside + (1 - beside) * k * k * (3 - 2 * k));
    },
    hide() { shown = 0; mesh.visible = false; },
    dispose() { geometry.dispose(); material.dispose(); mesh.removeFromParent(); },
  };
}
