// Camera-space holo dots and the Longshot's etched cross use the view-model
// layer so live optics never displace the point of aim. A gun may carry its dot
// along while it kicks (`place`); at rest every dot is back on the shot ray.
import {
  AdditiveBlending,
  Group,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
} from "../vendor/three-r180.js";
import { zc } from "../core/config.js";

function holoMaterial(fragment) {
  return new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {},
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: fragment,
  });
}

export function createAimReticle(context) {
  const group = new Group();
  group.name = "aim-reticle";
  group.position.set(0, 0, -0.4);

  const dot = new Mesh(
    new PlaneGeometry(0.012, 0.012),
    holoMaterial(`
      varying vec2 vUv;
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float core = 1.0 - smoothstep(0.18, 0.42, r);
        float halo = (1.0 - smoothstep(0.35, 1.0, r)) * 0.35;
        vec3 col = vec3(0.55, 1.0, 0.25) * (core * 1.7 + halo);
        gl_FragColor = vec4(col, core + halo);
      }`),
  );
  dot.name = "reticle-dot";

  const cross = new Mesh(
    new PlaneGeometry(0.055, 0.055),
    holoMaterial(`
      varying vec2 vUv;
      void main() {
        vec2 p = vUv - 0.5;
        // Even-sized viewports can put the centre between two pixels.
        // Keep both strokes visible when the rendered sight is small.
        vec2 pixel = fwidth(p);
        vec2 width = max(vec2(0.0035), pixel * 0.72);
        vec2 stroke = 1.0 - smoothstep(width - pixel * 0.5, width + pixel * 0.5, abs(p));
        float lineV = stroke.x * (1.0 - step(0.44, abs(p.y)));
        float lineH = stroke.y * (1.0 - step(0.44, abs(p.x)));
        float centre = 1.0 - smoothstep(0.010, 0.018, length(p));
        float mil = 0.0;
        for (int i = 1; i <= 3; i++) {
          float y = -0.09 * float(i);
          mil += (1.0 - smoothstep(0.003, 0.006, abs(p.y - y))) * (1.0 - smoothstep(0.02, 0.03, abs(p.x)));
        }
        float reticle = clamp(lineV + lineH + centre + mil, 0.0, 1.0);
        gl_FragColor = vec4(vec3(0.65, 1.0, 0.42) * reticle * 1.2, reticle);
      }`),
  );
  cross.name = "reticle-cross";

  group.add(dot, cross);
  group.traverse((obj) => {
    obj.layers.set(zc);
    obj.renderOrder = 999;
    obj.frustumCulled = false;
  });
  context.camera.add(group);
  group.visible = false;

  return {
    group,
    setMode(mode) {
      dot.visible = mode === "holo";
      cross.visible = mode === "cross";
    },
    setVisible(visible) {
      group.visible = !!visible;
    },
    // `at`: a point in camera space the dot is seen over; null puts it back in the middle.
    place(at = null) {
      const scale = at && at.z < -1e-3 ? group.position.z / at.z : 0;
      group.position.x = scale ? at.x * scale : 0;
      group.position.y = scale ? at.y * scale : 0;
    },
  };
}
