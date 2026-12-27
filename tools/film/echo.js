// An interrupted depth scan. Samples are assembled directly in azimuth /
// elevation strips. No operator asset, skeleton, face illustration or sprites.
import * as T from "../../src/vendor/three-r180.js";

export function createEcho(renderer, ctx) {
  const camera = new T.PerspectiveCamera(38, 16 / 9, 0.025, 90);
  const cloud = new T.Group(),
    sample = [],
    gain = [];
  let seed = 3304;
  const rnd = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  const tau = 2 * Math.PI;
  const { cos, sin, abs, pow } = Math;
  const flat = (x) => Math.sign(x) * pow(abs(x), 0.36);
  const point = (x, y, z, energy, band) => {
    sample.push(x, y, z);
    gain.push(energy, band, rnd());
  };
  // Lacquered ceramic dome, narrow horizontal aperture, layered filter below.
  for (let i = 0; i < 310; i++) {
    const v = i / 310,
      y = v * 1.86 - 0.8;
    const bevel = pow(1 - pow(abs(v * 2 - 1), 4.5), 0.22);
    for (let j = 0; j < 880; j++) {
      const a = (j / 880 - 0.5) * tau,
        x = flat(sin(a)),
        z = flat(cos(a));
      const front = abs(a) < 1.01;
      const visor = front && abs(y - 0.26) < 0.127;
      const panel = abs(a) < 0.58 && y < 0.09;
      const louvre = panel ? (i % 8 < 2 ? 0.055 : -0.06) : 0;
      const slot = front && abs(y - 0.26) < 0.013 && abs(a) < 0.83;
      const d =
        bevel * (y < 0.124 ? 0.87 : 0.99) + (visor ? -0.09 : 0) + louvre;
      const lighting =
        0.13 + 0.44 * pow(abs(x), 4) + 0.49 * (i % 11 < 1 ? 1 : 0);
      if (visor && !slot && rnd() < 0.94) continue;
      if (front && abs(y - 0.26) < 0.036 && !slot) continue;
      point(
        0.72 * x * d,
        y,
        0.85 * z * d,
        slot ? 1.5 : lighting * (panel ? 0.46 : 1),
        slot ? 2 : 0,
      );
    }
  }
  for (const side of [-1, 1]) {
    // Stacked optical baffles, parallel ribs over the brow.
    for (let j = 0; j < 16; j++) {
      for (let i = 0; i < 340; i++) {
        let a = i / 340;
        point(
          side * (0.04 + a * 0.49),
          0.48 + j * 0.018 - 0.05 * a,
          0.86 + 0.055 * (1 - a),
          0.31 + (j % 3) * 0.07,
          0,
        );
      }
    }
    for (let j = 0; j < 7; j++) {
      for (let i = 0; i < 380; i++) {
        const d = i / 380;
        point(
          side * (0.385 + j * 0.014),
          0.027 - d * 0.53,
          0.794 - d * 0.1,
          0.42,
          0,
        );
      }
    }
    // Side rails, receiver discs, corrugated hoses and cable looms.
    for (let j = 0; j < 23000; j++) {
      const a = rnd() * tau,
        r = rnd() * 0.438;
      const x = 0.72 + 0.14 * (1 - r) + 0.021 * cos(r * 133);
      point(
        x * side,
        0.17 + r * sin(a),
        -0.13 + r * cos(a),
        0.18 + pow(sin(69 * r), 8) * 0.71,
        0,
      );
    }
    for (let j = 0; j < 28; j++) {
      const a = j * 0.28,
        r = 0.18 * rnd();
      for (let k = 0; k < 490; k++) {
        const q = k / 490;
        point(
          side * (0.58 + r * cos(a) + 0.32 * sin(q * 3.35)),
          -0.15 - q * 1.65,
          0.04 + 0.36 * sin(q * 3.1 + a * 0.28) - q * 0.41,
          0.21 + 0.31 * sin(k * 0.22) ** 2,
          0,
        );
      }
    }
    for (let j = 0; j < 7; j++) {
      const h = 0.88 + rnd() * 0.76,
        x = (0.85 + rnd() * 0.44) * side;
      for (let i = 0; i < 1200; i++)
        point(
          x + 0.04 * rnd(),
          -0.92 + h * rnd(),
          -0.68 + 0.03 * rnd(),
          0.25,
          j === 2 ? 1 : 0,
        );
    }
  }
  // Cropped shoulder and raised collar.
  for (let j = 0; j < 154000; j++) {
    const a = rnd() * tau,
      h = rnd();
    const r = 0.67 + 1.51 * Math.min(1, h * 1.89) + 0.031 * cos(a * 38);
    point(
      flat(sin(a)) * r,
      -0.75 - h * 1.83 + 0.19 * cos(a * 2),
      flat(cos(a)) * (0.45 + r * 0.36) - 0.27,
      0.105 + 0.37 * pow(cos(h * 111), 8),
      0,
    );
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute("position", new T.Float32BufferAttribute(sample, 3));
  geometry.setAttribute("signal", new T.Float32BufferAttribute(gain, 3));
  const U = {
    phase: { value: 0 },
    resolution: { value: renderer.domElement.width / 1600 },
  };
  const mat = new T.ShaderMaterial({
    uniforms: U,
    depthWrite: false,
    transparent: true,
    blending: T.AdditiveBlending,
    vertexShader: `
      uniform float phase,resolution;
      attribute vec3 signal;
      varying vec3 col;
      void main(){
        float z=signal.z;
        vec3 p=position;
        float scan=1.45-4.1*phase;
        float reveal=smoothstep(scan-.67,scan+.46,p.y);
        float noise=step(.99,z);
        p.x+=(1.-reveal)*(.05+noise*.48)+.002*sin(p.y*380.)+(z-.5)*.009;
        vec4 eye=modelViewMatrix*vec4(p,1.);
        float front=smoothstep(-.62,.89,p.z-.22*p.x);
        vec3 c=signal.y>1.5?vec3(1.,.31,.14):signal.y>.5?vec3(1.,.84,.09):vec3(.94,.013,.135);
        float sweep=exp(-33.*abs(scan-p.y));
        float amount=(.48+.61*reveal)*(.29+front*.65)*(.35+.65*z);
        col=c*amount*signal.x+vec3(1.,.52,.12)*sweep*.43;
        gl_PointSize=resolution*(1.+z*.45+float(signal.y>1.5)*1.4);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader: "varying vec3 col;void main(){gl_FragColor=vec4(col,1.);}",
  });
  cloud.add(new T.Points(geometry, mat));
  return (u) => {
    U.phase.value = u;
    cloud.rotation.set(0.18 - u * 0.2, -0.98 + u * 0.84, -0.09);
    camera.position.set(0.3, 0, 2.37 + u * 2.62);
    camera.lookAt(0, 0.32 - u * 0.44, 0);
    camera.setViewOffset(1600, 900, -225, -17, 1600, 900);
    camera.updateProjectionMatrix();
    renderer.render(cloud, camera);
    ctx.drawImage(renderer.domElement, 0, 0, 1600, 900);
    const v = cloud.localToWorld(new T.Vector3(0, 0.26, 0.75)).project(camera);
    return [(v.x + 1) * 800, (1 - v.y) * 450];
  };
}
