// The echo posts of one match: their bodies (echo-models.js), the glint that is all that gives one away,
// the light in its lens while it is awake, and the picture it throws up (echo-picture.js). Everything is made in begin(), so nothing is built or compiled in a fight.
// Driven by src/raid/bounty-props.js; knows no rules.
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial,
  ShaderMaterial, Sphere, Vector3,
} from "../vendor/three-r180.js";
import { BOUNTY, titleDef } from "../match/bounty-config.js";
import { bodyOf, createEchoBoxes, echoPaint, onPost, SOCKET } from "./echo-models.js";
import { createPictures } from "./echo-picture.js";

const BONE = 0xfff1c2; // nobody's: a squad's free chance
const PICTURE_SHOWN = 45; // metres: from further off a picture is not drawn
const FLASH = 0.7; // seconds of light as it wakes
const DYING = 1.2; // seconds its lens takes to go out
const EYES = 1.5; // metres over the floor: the middle of a picture
const OFF = { wall: 0.3, panel: 0.3, desk: 0.1 }; // metres it hangs in front of the thing it comes from

// ------------------------------------------------------------------ the glint

/** A number of a post's own out of where it is: the same on every page. 0..1 */
export function postSeed(id, pos) {
  let hash = 0x811c9dc5;
  for (const char of `${id}:${Math.round(pos.x * 10)}:${Math.round(pos.z * 10)}`) hash = Math.imul(hash ^ char.charCodeAt(0), 0x01000193);
  return mixed(hash);
}
function mixed(hash) {
  hash = Math.imul(hash ^ (hash >>> 15), 0x2c1b3c6d);
  hash = Math.imul(hash ^ (hash >>> 12), 0x297a2d39);
  return ((hash ^ (hash >>> 15)) >>> 0) / 4294967296;
}

/** How bright the metal catches the light at `time`: once every `every` seconds or so, never on a beat. 0..1 */
export function glintLevel(seed, time, { every: [least, most], lasts } = BOUNTY.echo.glint) {
  const period = (least + most) / 2, turn = Math.floor(time / period + seed), into = (time / period + seed - turn) * period;
  const since = into - mixed(Math.imul(turn + 1, 0x9e3779b1) ^ Math.floor(seed * 4294967296)) * (most - least) / 2;
  if (since <= 0 || since >= lasts) return 0;
  const t = since / lasts;
  return t < 0.3 ? Math.sin(t / 0.3 * Math.PI / 2) ** 2 : Math.cos((t - 0.3) / 0.7 * Math.PI / 2) ** 2;
}

// That many short swells of light, then a rest: as everything that belongs to a title (bounty-props.js).
function beatOf(time, beats) {
  const t = ((time % 2.4) + 2.4) % 2.4;
  let level = 0;
  for (let beat = 0; beat < beats; beat++) {
    const since = t - beat * 0.34;
    if (since >= 0) level = Math.max(level, Math.min(1, since / 0.04) * Math.exp(-since / 0.16));
  }
  return level;
}

// Small stars of light that face the eye: per post one on a metal edge and one in the lens.
const starLight = () => new ShaderMaterial({
  vertexShader: `
    attribute vec2 corner;
    attribute vec4 light; // colour, and how much of it
    attribute float size;
    varying vec2 vAt;
    varying vec4 vLight;
    void main() {
      vec4 view = viewMatrix * modelMatrix * vec4(position, 1.0);
      float away = max(0.1, -view.z), reach = light.a > 0.0 ? size * (1.0 + 0.12 * away) : 0.0;
      view.xyz *= 1.0 - min(0.4, reach * 0.55 / away); // clear of the thing it is on
      view.xy += corner * reach;
      vAt = corner;
      vLight = light;
      gl_Position = projectionMatrix * view;
    }`,
  fragmentShader: `
    varying vec2 vAt;
    varying vec4 vLight;
    void main() {
      float turn = 0.35 - vLight.a * 0.3, c = cos(turn), s = sin(turn);
      vec2 at = abs(mat2(c, s, -s, c) * vAt);
      float r = length(vAt);
      float light = exp(-r * r * 90.0) * 2.4 + exp(-r * r * 9.0) * 0.16
        + exp(-at.y * 38.0 - at.x * 3.2) * 1.4 + exp(-at.x * 38.0 - at.y * 5.5) * 0.8;
      gl_FragColor = vec4(vLight.rgb * light * vLight.a * max(0.0, 1.0 - r), 1.0);
      #include <colorspace_fragment>
    }`,
  transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide, fog: false, toneMapped: false,
});

function starShape(points) { // [{ at, size }]
  const position = [], corner = [], size = [], index = [];
  points.forEach((point, i) => {
    for (const c of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      position.push(...point.at);
      corner.push(...c);
      size.push(point.size);
    }
    index.push(...[0, 1, 2, 2, 1, 3].map((n) => i * 4 + n));
  });
  const geometry = new BufferGeometry().setIndex(index);
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("corner", new Float32BufferAttribute(corner, 2));
  geometry.setAttribute("size", new Float32BufferAttribute(size, 1));
  geometry.setAttribute("light", new BufferAttribute(new Float32Array(points.length * 16), 4));
  geometry.boundingSphere = new Sphere(new Vector3(), Infinity);
  return geometry;
}

// ------------------------------------------------------------------ the lens of one that is awake

function lensShape() {
  const position = [], colour = [], index = [];
  const band = (r0, r1, level, z) => { // a ring of eight, or a disc with r0 = 0
    const first = position.length / 3;
    for (let i = 0; i < 8; i++) for (const r of [r0, r1]) {
      const t = ((i + 0.5) / 8) * Math.PI * 2;
      position.push(Math.cos(t) * r, Math.sin(t) * r, z);
      colour.push(level, level, level);
    }
    for (let i = 0; i < 8; i++) {
      const a = first + i * 2, b = first + ((i + 1) % 8) * 2;
      index.push(a, a + 1, b + 1, a, b + 1, b);
    }
  };
  band(0, SOCKET * 0.42, 1.25, 0.012);
  band(SOCKET * 0.42, SOCKET * 0.8, 0.05, 0.013); // dark glass
  band(SOCKET * 0.8, SOCKET * 0.97, 0.8, 0.004); // what gets out round it
  const geometry = new BufferGeometry().setIndex(index);
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colour, 3));
  return geometry;
}

// ------------------------------------------------------------------

export function createEchoPosts(parent) {
  const root = new Group(), marks = new Map(), posts = new Map();
  root.name = "echo-posts";
  parent.add(root);
  const starPaint = starLight(), lensGeometry = lensShape(), pictures = createPictures();
  const { glint, showSeconds } = BOUNTY.echo;
  let boxes = null, stars = null, warming = 0, paint = null;

  function reset() {
    for (const post of posts.values()) {
      post.picture.dispose();
      post.lens.material.dispose();
    }
    boxes?.geometry.dispose();
    stars?.geometry.dispose();
    root.clear();
    posts.clear();
    marks.clear();
    boxes = stars = null;
    warming = 0;
  }

  // echoes: [{ id, pos, body, at, out, coat }] (src/world/indoor-spots.js). One that has only an id and a
  // pos has no body: its picture hangs over the place. roomSun: the daylight in the map's rooms
  // (context.ground.roomSun), for the paint of the posts.
  function begin(echoes, { physics = null, roomSun = null } = {}) {
    reset();
    const built = echoes.filter((post) => post.at && post.out);
    if (roomSun) paint ||= echoPaint(roomSun);
    if (built.length) root.add(boxes = createEchoBoxes(built, paint || undefined));
    const points = [];
    echoes.forEach((post, index) => {
      const { id, pos } = post, body = bodyOf(post), whole = Boolean(post.at && post.out);
      const frame = whole ? post : { at: [pos.x, pos.y + 1.2, pos.z], out: [0, 1] };
      const slot = whole ? onPost(frame, body.slot) : frame.at, off = whole ? OFF[post.body] ?? OFF.wall : 0;
      marks.set(id, { mark: { x: slot[0], y: slot[1], z: slot[2] }, out: whole ? [...post.out] : null });

      const centre = [frame.at[0] + frame.out[0] * off, pos.y + EYES, frame.at[2] + frame.out[1] * off];
      const over = physics?.raycast?.(new Vector3(...centre), new Vector3(0, 1, 0), 0.75);
      if (over) centre[1] -= 0.75 - over.dist;
      const picture = pictures.create({ centre, out: frame.out, from: { x: slot[0], y: slot[1], z: slot[2] } });

      const lens = new Mesh(lensGeometry, new MeshBasicMaterial({ color: 0, vertexColors: true, fog: false, toneMapped: false, side: DoubleSide }));
      lens.position.set(...onPost(frame, body.lens));
      lens.rotation.set(body.lean, Math.atan2(frame.out[0], frame.out[1]), 0, "YXZ");
      lens.visible = false;
      root.add(lens, picture.group);
      points.push({ at: onPost(frame, body.edge), size: 0.12 }, { at: slot, size: 0.2 });
      posts.set(id, { index, pos, picture, lens, colour: new Color(), whole, seed: postSeed(id, pos), edge: points[index * 2].at, flash: 0, awake: 0 });
    });
    if (!points.length) return;
    stars = new Mesh(starShape(points), starPaint);
    stars.name = "echo-glints";
    stars.renderOrder = 8;
    stars.visible = false;
    const { light } = stars.geometry.attributes;
    for (let v = 0; v < light.count; v++) light.setXYZW(v, 1, 0.97, 0.9, 0);
    root.add(stars);
    warming = 3;
  }

  function show(id, target) {
    const post = posts.get(id);
    if (!post) return;
    const title = target ? titleDef(target.title) : null;
    post.picture.show(target, showSeconds, title?.colour ?? BONE, title?.beats ?? 1);
  }

  // It wakes, in the colour of the core that woke it, for as long as its picture stands.
  function wake(id, colour) {
    const post = posts.get(id);
    if (!post) return;
    post.flash = FLASH;
    post.awake = showSeconds;
    const { light } = stars.geometry.attributes, { r, g, b } = post.colour.setHex(colour ?? BONE);
    for (let v = 0; v < 4; v++) light.setXYZW(post.index * 8 + 4 + v, r, g, b, 0);
  }

  const setStar = (light, star, level) => {
    if (light.getW(star * 4) === level) return false;
    for (let v = 0; v < 4; v++) light.setW(star * 4 + v, level);
    return true;
  };

  // eye: where the camera is. time: the match's, so that a glint falls at the same moment on every page.
  // known: the posts as this squad knows them, in their order; one it has asked does not glint for it any more.
  function update(dt, { eye = null, time = 0, known = null } = {}) {
    if (!stars) return;
    const { light } = stars.geometry.attributes;
    let lit = false, changed = false;
    for (const post of posts.values()) {
      const away = eye ? Math.hypot(eye.x - post.edge[0], eye.y - post.edge[1], eye.z - post.edge[2]) : 0;
      post.picture.update(dt, away < PICTURE_SHOWN, beatOf, time);
      let level = 0;
      if (post.whole && away < glint.range && !post.picture.showing && !known?.[post.index]?.asked) {
        level = glintLevel(post.seed, time, glint) * Math.min(1, (glint.range - away) / (glint.range * 0.2)) * (0.6 + 0.4 * Math.min(1, away / 5));
      }
      changed = setStar(light, post.index * 2, level) || changed;
      if (post.flash > 0) post.flash = Math.max(0, post.flash - dt);
      if (post.awake > 0) {
        post.awake = Math.max(0, post.awake - dt);
        post.lens.material.color.copy(post.colour).multiplyScalar(Math.min(1, post.awake / DYING));
        post.lens.visible = post.whole && post.awake > 0;
      }
      const flash = post.flash > 0 && away < PICTURE_SHOWN ? (post.flash / FLASH) ** 2 * 1.6 : 0;
      changed = setStar(light, post.index * 2 + 1, flash) || changed;
      lit ||= level > 0 || flash > 0;
    }
    if (changed) light.needsUpdate = true;
    stars.visible = lit || warming > 0;
    // The first frames of a match draw a picture and a lens once, dark: their shaders and buffers are
    // then where they belong before anyone wakes a post.
    if (warming > 0) {
      warming--;
      if (boxes) boxes.frustumCulled = warming === 0;
      for (const post of posts.values()) {
        for (const mesh of post.picture.group.children) mesh.frustumCulled = warming === 0;
        if (!post.picture.showing) post.picture.group.visible = warming > 0;
        post.lens.frustumCulled = warming === 0;
        if (!post.awake) post.lens.visible = warming > 0 && post.whole;
      }
    }
  }

  return {
    root, marks, begin, show, wake, update, reset,
    dispose() {
      reset();
      for (const resource of [starPaint, lensGeometry, pictures, paint]) resource?.dispose();
      root.removeFromParent();
    },
  };
}
