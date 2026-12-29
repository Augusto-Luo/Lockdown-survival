// What an echo post throws up when it is woken: the site in miniature, hanging in front of the post at
// the height of the eyes, with one place on it. North is away and up, as on the minimap. An arrow is the
// post itself, pointing the way whoever works it looks. The place is a needle of light in the colour and
// the beats of whoever it belongs to, hairlines from it to the edges, and its coordinates in the form of
// the readout under the minimap (src/ui/coords.js). The lines are whole where a Mini-Boss still has its
// core, and dashes where the core is out: it may have moved on by the time they are there.
//
// All of it is strokes of light: one material, one geometry for the site (echo-relief.js), and per picture
// a small one for its marks, both made up front. It lights nothing; a film of smoke behind it keeps it
// legible against a sunlit wall.
import {
  BufferAttribute, BufferGeometry, Color, CustomBlending, DoubleSide, Group, Mesh, OneFactor, OneMinusSrcAlphaFactor,
  ShaderMaterial, Sphere, Vector3,
} from "../vendor/three-r180.js";
import { coordsText } from "../ui/coords.js";
import { EDGE, RINGS, ROOFS } from "./echo-relief.js";

const SCALE = 1 / 350, RISE = 1.35; // metres of picture for a metre of the site; and how much taller things stand on it
const TILT = 0.98; // how far it is tipped up towards the reader, from lying flat
const SITE = 0, ROOF = 1, PLACE = 2, POST = 3, SMOKE = 4; // what a stroke is part of
const IN = 0.6, OUT = 0.5, NOTHING = 1.5; // seconds to come up and to go; and what is left of it with nothing to show

const cosT = Math.cos(TILT), sinT = Math.sin(TILT);
const xs = EDGE.filter((_, i) => i % 2 === 0), zs = EDGE.filter((_, i) => i % 2);
const middle = (list) => (Math.min(...list) + Math.max(...list)) / 20;
const MID = [middle(xs), middle(zs)];
const HALF = [(Math.max(...xs) - Math.min(...xs)) / 20 * SCALE, (Math.max(...zs) - Math.min(...zs)) / 20 * SCALE];

/** A point of the site in the picture's own frame: x to the right, y up, z towards the reader. lift: how far over it. */
export function onPicture(x, y, z, lift = 0) {
  const a = (x - MID[0]) * SCALE, up = y * SCALE * RISE + lift, b = (z - MID[1]) * SCALE;
  return [a, up * cosT - b * sinT, up * sinT + b * cosT];
}

// ------------------------------------------------------------------ strokes

// Each is a ribbon that turns to the eye: four corners that know both its ends.
function strokes(capacity) {
  const here = new Float32Array(capacity * 12), there = new Float32Array(capacity * 12), look = new Float32Array(capacity * 16);
  const index = new Uint16Array(capacity * 6);
  for (let i = 0; i < capacity; i++) index.set([0, 1, 2, 2, 1, 3].map((n) => i * 4 + n), i * 6);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(here, 3));
  geometry.setAttribute("there", new BufferAttribute(there, 3));
  geometry.setAttribute("look", new BufferAttribute(look, 4));
  geometry.setIndex(new BufferAttribute(index, 1));
  geometry.boundingSphere = new Sphere(new Vector3(0, 0, 0), 0.95);
  let count = 0;
  return {
    geometry,
    clear() { count = 0; },
    add(a, b, width, level, part) {
      if (count >= capacity) return;
      for (let corner = 0; corner < 4; corner++) {
        const v = count * 4 + corner, first = corner < 2;
        here.set(first ? a : b, v * 3);
        there.set(first ? b : a, v * 3);
        look.set([corner % 2 ? 1 : -1, first ? width : -width, level, part], v * 4);
      }
      count++;
    },
    done() {
      geometry.setDrawRange(0, count * 6);
      for (const name of ["position", "there", "look"]) geometry.attributes[name].needsUpdate = true;
      return geometry;
    },
  };
}

function siteGeometry() {
  const corners = (ring) => (ring.length - 1) / 2;
  const b = strokes(1 + EDGE.length / 2 + RINGS.reduce((sum, ring) => sum + corners(ring), 0) + ROOFS.length + 8);
  b.add([0, -HALF[1] - 0.08, -0.02], [0, HALF[1] + 0.16, -0.02], HALF[0] + 0.2, 1, SMOKE);
  const loop = (list, from, y, width, level, part) => {
    for (let i = from; i < list.length; i += 2) {
      const j = i + 2 < list.length ? i + 2 : from;
      b.add(onPicture(list[i] / 10, y, list[i + 1] / 10), onPicture(list[j] / 10, y, list[j + 1] / 10), width, level, part);
    }
  };
  loop(EDGE, 0, 0, 0.0014, 0.8, SITE);
  // north: a tick on the far edge
  const top = Math.min(...zs) / 10;
  b.add(onPicture(MID[0], 0, top - 3), onPicture(MID[0], 0, top - 11), 0.0022, 0.9, SITE);
  for (const [x0, x1, z, h] of ROOFS) b.add(onPicture(x0 / 10, h / 10, z / 10), onPicture(x1 / 10, h / 10, z / 10), 0.0012, 0.26 + 0.012 * Math.min(30, h / 10), ROOF);
  for (const ring of RINGS) loop(ring, 1, ring[0] / 10, 0.0014, 0.5 + 0.02 * Math.min(30, ring[0] / 10), SITE);
  return b.done();
}

// Digits as strokes, on a grid one wide and two high.
const GLYPHS = {
  0: [[0, 0, 1, 0, 1, 2, 0, 2, 0, 0]], 1: [[0.15, 1.6, 0.55, 2, 0.55, 0]], 2: [[0, 2, 1, 2, 1, 1, 0, 1, 0, 0, 1, 0]],
  3: [[0, 2, 1, 2, 1, 0, 0, 0], [0.25, 1, 1, 1]], 4: [[0, 2, 0, 1, 1, 1], [1, 2, 1, 0]], 5: [[1, 2, 0, 2, 0, 1, 1, 1, 1, 0, 0, 0]],
  6: [[1, 2, 0, 2, 0, 0, 1, 0, 1, 1, 0, 1]], 7: [[0, 2, 1, 2, 0.45, 0]], 8: [[0, 0, 1, 0, 1, 2, 0, 2, 0, 0], [0, 1, 1, 1]],
  9: [[0, 0, 1, 0, 1, 2, 0, 2, 0, 1, 1, 1]], X: [[0, 0, 1, 2], [0, 2, 1, 0]], Y: [[0, 2, 0.5, 1, 1, 2], [0.5, 1, 0.5, 0]],
  Z: [[0, 2, 1, 2, 0, 0, 1, 0]], "-": [[0.15, 1, 0.85, 1]], ".": [[0.38, 0, 0.62, 0]],
};
const DIGIT = 0.0215, ADVANCE = 0.0315;
const DASH = 11; // metres of line, and as many without, to where a time core is that has left its place

/** The coordinates of a place as the picture writes them. */
export const placeText = (pos) => coordsText(pos, 0).split("  ·")[0];

// ------------------------------------------------------------------ the light they are drawn with

const material = () => new ShaderMaterial({
  uniforms: {
    colour: { value: new Color() }, level: { value: 0 }, beat: { value: 0 }, grow: { value: 0 }, tear: { value: 0 },
    clock: { value: 0 },
  },
  vertexShader: `
    attribute vec3 there;
    attribute vec4 look; // which side, half the width (its sign: which end), level, part
    uniform float tear, clock;
    varying vec4 vLook;
    varying vec3 vAt;
    float hash(float n) { return fract(sin(n * 127.1 + floor(clock * 17.0) * 31.7) * 43758.5453); }
    vec3 place(vec3 at) {
      float row = floor(at.y * 34.0);
      if (look.w < 3.5) at.x += (hash(row) - 0.5) * tear * tear * 0.7;
      return at;
    }
    void main() {
      vec3 at = place(position);
      vec4 world = modelMatrix * vec4(at, 1.0);
      vAt = at;
      vLook = vec4(look.x, 0.0, look.zw);
      if (look.w > 3.5) { // the smoke behind it stands upright, as wide as it says
        world = modelMatrix * vec4(at + vec3(look.x * abs(look.y), 0.0, 0.0), 1.0);
        vLook.y = look.y > 0.0 ? -1.0 : 1.0;
      } else {
        vec3 along = (modelMatrix * vec4(place(there), 1.0)).xyz - world.xyz;
        vec3 eye = cameraPosition - world.xyz;
        float away = length(eye);
        // never thinner than about a pixel and a half, and then dimmer instead
        float width = max(abs(look.y), 1.5 * away / (projectionMatrix[1][1] * 1080.0));
        vLook.z *= max(0.5, abs(look.y) / width);
        world.xyz += normalize(cross(along * sign(look.y), eye) + vec3(1e-7)) * look.x * width * 1.9;
      }
      gl_Position = projectionMatrix * viewMatrix * world;
    }`,
  fragmentShader: `
    uniform vec3 colour;
    uniform float level, beat, grow, tear, clock;
    varying vec4 vLook;
    varying vec3 vAt;
    float hash(float n) { return fract(sin(n * 91.7 + floor(clock * 23.0) * 17.3) * 43758.5453); }
    void main() {
      float part = vLook.w;
      if (part > 3.5) {
        vec2 off = vLook.xy * vLook.xy;
        float shade = 1.0 - smoothstep(0.3, 1.0, dot(off, off));
        gl_FragColor = vec4(0.0, 0.0, 0.0, shade * 0.8 * min(1.0, level * grow));
        return;
      }
      // it is written from the foot up, bright where it is being written
      float up = (vAt.y + 0.52) / 1.12, front = grow * 1.15 - up;
      if (front < 0.0 || hash(floor(vAt.y * 85.0)) < tear * 0.8) discard;
      float light = exp(-vLook.x * vLook.x * 3.2) * vLook.z * level * (1.0 + 2.2 * exp(-front * 22.0) * step(grow, 0.999));
      light *= 0.9 + 0.1 * sin(vAt.y * 780.0 - clock * 9.0);
      vec3 tint = vec3(0.34, 0.8, 0.92);
      if (part > 2.5) tint = vec3(1.0, 0.98, 0.92);
      else if (part > 1.5) { light *= 0.75 + 1.6 * beat; tint = colour; }
      gl_FragColor = vec4(tint * light, 0.0);
      #include <colorspace_fragment>
    }`,
  transparent: true, depthWrite: false, side: DoubleSide, fog: false, toneMapped: false,
  blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
});

function dress() {
  const { uniforms } = this.material, { look } = this.userData;
  uniforms.colour.value.copy(look.colour);
  for (const name of ["level", "beat", "grow", "tear", "clock"]) uniforms[name].value = look[name];
  this.material.uniformsNeedUpdate = true;
}

const ramp = (from, to, value) => { const t = Math.max(0, Math.min(1, (value - from) / (to - from))); return t * t * (3 - 2 * t); };

/** What every picture shares: the light and the site. */
export function createPictures() {
  const light = material(), site = siteGeometry();

  /** One picture. centre: where it hangs; out: [x, z] towards whoever reads it; from: the post's place on the site. */
  function create({ centre, out, from }) {
    const group = new Group(), look = { colour: new Color(), level: 0, beat: 0, grow: 0, tear: 0, clock: 0 };
    group.name = "echo-picture";
    group.position.set(...centre);
    group.rotation.y = Math.atan2(out[0], out[1]);
    group.visible = false;
    const lines = strokes(300), sheet = new Mesh(site, light), marks = new Mesh(lines.done(), light);
    for (const [order, mesh] of [sheet, marks].entries()) {
      mesh.onBeforeRender = dress;
      mesh.userData.look = look;
      mesh.renderOrder = 6 + order;
      group.add(mesh);
    }
    let age = 0, lasts = 0, target = null, beats = 1;

    function mark(x, y, z, list, width, level, part, step = 1) { // a figure lying on the site, in metres; step 2: every other side of it
      for (let i = 1; i < list.length; i += step) lines.add(onPicture(x + list[i - 1][0], y, z + list[i - 1][1]), onPicture(x + list[i][0], y, z + list[i][1]), width, level, part);
    }
    const ring = (r, n = 16) => Array.from({ length: n + 1 }, (_, i) => [Math.cos(i / n * Math.PI * 2) * r, Math.sin(i / n * Math.PI * 2) * r]);

    function write() {
      lines.clear();
      if (!target) return lines.done();
      const { x, y, z } = target.pos;
      // the post: an arrow that looks the way its reader does
      const ahead = [-out[0], -out[1]], aside = [-ahead[1], ahead[0]];
      const arrow = [[9, 0], [-6, 5.5], [-2.5, 0], [-6, -5.5], [9, 0]].map(([a, b]) => [ahead[0] * a + aside[0] * b, ahead[1] * a + aside[1] * b]);
      mark(from.x, from.y, from.z, arrow, 0.0021, 1.25, POST);
      // the place: hairlines over the site, a ring, the needle
      const x0 = MID[0] - HALF[0] / SCALE, x1 = MID[0] + HALF[0] / SCALE, z0 = MID[1] - HALF[1] / SCALE, z1 = MID[1] + HALF[1] / SCALE;
      const loose = target.kind === "core";
      for (const [[ax, az], [bx, bz]] of [[[x - 8, z], [x0, z]], [[x + 8, z], [x1, z]], [[x, z - 8], [x, z0]], [[x, z + 8], [x, z1]]]) {
        const long = Math.max(0, Math.hypot(bx - ax, bz - az)), dash = loose ? DASH : long;
        for (let from = 0; from < long; from += dash * 2) {
          const at = (metres) => onPicture(ax + (bx - ax) * Math.min(1, metres / long), 0, az + (bz - az) * Math.min(1, metres / long));
          lines.add(at(from), at(from + dash), loose ? 0.0017 : 0.0013, loose ? 0.9 : 0.6, PLACE);
        }
      }
      mark(x, y, z, ring(6.5), 0.0024, 1, PLACE, loose ? 2 : 1);
      mark(x, y, z, ring(1.6, 6), 0.003, 1.3, PLACE);
      // the needle of a place at the north end stops short of the figures: it may not strike one out
      const text = placeText(target.pos), start = -(text.length - 1) * ADVANCE / 2 - DIGIT / 2, base = HALF[1] * sinT + 0.05;
      let head = 0.25;
      while (head > 0.05 && onPicture(x, y, z, head)[1] > base - 0.025) head -= 0.005;
      lines.add(onPicture(x, y, z), onPicture(x, y, z, head), 0.004, 1.5, PLACE);
      [...text].forEach((char, i) => {
        for (const path of GLYPHS[char] || []) for (let n = 2; n < path.length; n += 2) {
          const at = (k) => [start + i * ADVANCE + path[k] * DIGIT, base + path[k + 1] * DIGIT, -0.16];
          lines.add(at(n - 2), at(n), 0.0023, 1.3, POST);
        }
      });
      return lines.done();
    }

    return {
      group, look,
      get showing() { return lasts > 0; },
      get target() { return target; },
      /** next: { kind, title, pos } or null. */
      show(next, seconds, colour, count) {
        target = next;
        beats = count;
        age = 0;
        lasts = next ? seconds : NOTHING;
        look.colour.setHex(colour);
        write();
      },
      stop() { lasts = 0; group.visible = false; },
      /** beat: how bright the place is just now, from `beats` and the match's time. */
      update(dt, near, beatOf, time) {
        if (!lasts) return;
        age += dt;
        if (age >= lasts) { this.stop(); return; }
        const left = lasts - age, going = 1 - ramp(0, OUT, left);
        look.clock = age;
        look.grow = ramp(0, IN, age);
        look.beat = beatOf(time, beats);
        if (target) {
          const slip = Math.sin(age * 7.3) * Math.sin(age * 2.9 + 1) > 0.93 ? 0.24 : 0; // it loses its hold for a moment now and then
          look.tear = Math.max(1 - ramp(0, IN * 1.15, age), going, slip);
          look.level = (age < 0.3 && Math.floor(age * 26) % 3 === 1 ? 0.25 : 1) * (1 - going * 0.7);
        } else {
          look.tear = 0.66 + 0.34 * Math.abs(Math.sin(age * 11));
          look.level = (Math.floor(age * 21) % 4 === 1 ? 0.15 : 0.8) * ramp(0, 0.4, left);
        }
        group.visible = near;
      },
      dispose() { lines.geometry.dispose(); group.removeFromParent(); },
    };
  }

  return { create, dispose() { light.dispose(); site.dispose(); } };
}
