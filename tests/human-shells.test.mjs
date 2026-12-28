import test from "node:test";
import assert from "node:assert/strict";
import {
  BONE_NAMES,
  HUNTER_STYLES,
  OPERATOR_STYLES,
  TEAM_COLORS,
  buildRobotGeometry,
  buildRifleGeometry,
  operatorMaterial,
  setTeamColor,
  teamColor,
} from "../src/enemies/operator-mesh.js";
import { createOperator, loadHumanShells, updateHumanShell } from "../src/enemies/human-shells.js";
import { SURFACE } from "../src/enemies/bodies/shape-builder.js";
import { ENEMY_DIFFICULTY } from "../src/enemies/difficulty.js";
import { BOUNTY } from "../src/match/bounty-config.js";

const robots = Object.keys(OPERATOR_STYLES).filter(id => OPERATOR_STYLES[id].family === "robot");

test("every robot vertex is rigidly bound to exactly one skeleton bone", () => {
  for (const style of robots) {
    const geometry = buildRobotGeometry(style);
    const { position, skinIndex, skinWeight, glow, color } = geometry.attributes;
    assert.equal(skinIndex.count, position.count);
    assert.equal(glow.count, position.count);
    assert.equal(color.count, position.count);
    for (let index = 0; index < position.count; index++) {
      assert.ok(skinIndex.getX(index) > 0 && skinIndex.getX(index) < BONE_NAMES.length);
      assert.equal(skinWeight.getX(index), 1);
      assert.equal(skinWeight.getY(index) + skinWeight.getZ(index) + skinWeight.getW(index), 0);
    }
    // Budget: a detailed body is a few thousand triangles, the boss at most ten thousand.
    const triangles = position.count / 3;
    const limit = style === "boss" ? 10000 : 7000;
    assert.ok(triangles > 2500 && triangles <= limit, `${style} uses ${triangles} triangles`);
    assert.equal(buildRobotGeometry(style), geometry, "geometry is cached per archetype");
    for (let index = 0; index < position.array.length; index++) assert.ok(Number.isFinite(position.array[index]));
  }
});

test("every garrison grade and every hunter archetype has its own body", () => {
  for (const grade of Object.keys(ENEMY_DIFFICULTY)) {
    assert.equal(OPERATOR_STYLES[grade]?.family, "robot", `${grade} is a garrison robot`);
  }
  for (const id of ["warden", "ghost", "quartermaster"]) {
    assert.equal(OPERATOR_STYLES[id]?.family, "operator", `${id} is a playable class`);
  }
  for (const archetype of Object.keys(BOUNTY.archetypes)) {
    assert.equal(OPERATOR_STYLES[HUNTER_STYLES[archetype]]?.family, "operator", `${archetype} has an operator look`);
  }
  const shapes = new Set(robots.map((style) => buildRobotGeometry(style).attributes.position.count));
  assert.equal(shapes.size, robots.length, "no two styles share a mesh");
});

test("robot meshes exclude squad bodies and team colours remain configurable", () => {
  assert.throws(() => buildRobotGeometry("warden"), /Unknown robot grade/);
  setTeamColor("test-team", 0x00ff88);
  assert.equal(teamColor("test-team"), 0x00ff88);
  delete TEAM_COLORS["test-team"];
});

test("the body stands on the ground, faces +X and carries the firing arm at +Z", () => {
  const geometry = buildRobotGeometry("raider");
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  assert.ok(Math.abs(box.min.y) < 0.01 && box.max.y > 1.75 && box.max.y < 1.95);
  assert.ok(Math.abs(box.max.z + box.min.z) < 1e-6, "left/right symmetric");
  assert.ok(box.max.z < 0.95 && box.max.x < 0.3 && box.min.x > -0.3, "the T-pose stays inside the rig's reach");
  const { position, glow } = geometry.attributes;
  let visorX = -Infinity;
  for (let index = 0; index < position.count; index++) {
    if (glow.getX(index) > 3 && position.getY(index) > 1.6) visorX = Math.max(visorX, position.getX(index));
  }
  assert.ok(visorX > 0.09, "the glowing visor sits on the +X face of the helmet");
});

test("bodies and weapons share one material and one draw call each", async () => {
  const templates = await loadHumanShells();
  assert.ok(templates.length >= 1);
  const a = createOperator(templates[0], 0), b = createOperator(templates[0], 1);
  assert.equal(a.skin.material, b.skin.material);
  assert.equal(a.skin.material, operatorMaterial());
  assert.equal(a.skin.geometry, b.skin.geometry);
  let meshes = 0;
  a.group.traverse((object) => { if (object.isMesh && object.visible) meshes++; });
  assert.equal(meshes, 2, "one skinned body + one rifle (the muzzle flash is hidden)");
  assert.ok(a.skin.boundingSphere.radius > 1.5, "fixed culling bound instead of frustumCulled = false");
  assert.equal(a.skin.frustumCulled, true);
});

// The body material reads what each vertex is made of (shape-builder.js SURFACE). A colour nobody
// named falls back to one flat roughness and metalness, the look the map's surfaces do not have.
test("every vertex of every robot and procedural third-person weapon carries a named surface", () => {
  const named = new Set(Object.values(SURFACE).map(([rough, metal]) => `${rough}/${metal}`));
  const check = (name, geometry) => {
    const surface = geometry.getAttribute("surface");
    assert.ok(surface && surface.count === geometry.getAttribute("position").count, `${name} has the attribute`);
    let plain = 0;
    for (let i = 0; i < surface.count; i++) if (!named.has(`${+surface.getX(i).toFixed(2)}/${+surface.getY(i).toFixed(2)}`)) plain++;
    assert.equal(plain, 0, `${name}: ${plain} of ${surface.count} vertices are of nothing in particular`);
  };
  for (const id of robots) check(id, buildRobotGeometry(id));
  for (const id of ["m77", "bully", "wstr", "magnum"]) check(`the ${id}`, buildRifleGeometry(id));
  // the material is the one that reads it
  const shader = { vertexShader: "#include <common>\n#include <begin_vertex>", fragmentShader: "#include <common>\n#include <roughnessmap_fragment>\n#include <metalnessmap_fragment>\n#include <emissivemap_fragment>" };
  for (const use of ["skin", "rigid", "view"]) {
    const patched = { ...shader };
    operatorMaterial(use).onBeforeCompile(patched);
    assert.match(patched.vertexShader, /attribute vec2 surface/);
    assert.match(patched.fragmentShader, /roughnessFactor = vSurface\.x/);
    assert.match(patched.fragmentShader, /metalnessFactor = vSurface\.y/);
  }
});

const RIFLE_TRIANGLES = 120;

test("third-person weapons are tiny silhouettes with solver anchors", () => {
  for (const id of ["m77", "bully", "wstr", "magnum"]) {
    const geometry = buildRifleGeometry(id);
    assert.ok(geometry.attributes.position.count / 3 < RIFLE_TRIANGLES);
    const { muzzle, fore, mag, bolt } = geometry.userData.anchors;
    assert.ok(muzzle[2] < fore[2] && fore[2] < 0, "muzzle and handguard sit ahead of the grip (-Z)");
    assert.equal(mag.length, 3);
    assert.equal(bolt.length, 3);
  }
});

test("archetypes swap silhouette without rebuilding the rig", () => {
  const human = createOperator();
  const skeleton = human.skeleton;
  human.setStyle("heavy");
  assert.equal(human.skin.geometry, buildRobotGeometry("heavy"));
  assert.equal(human.skin.skeleton, skeleton);
});

test("class look and team colour are chosen per actor", () => {
  const human = createOperator({ id: "lobby", style: "ghost", team: "bravo" });
  assert.equal(human.style, "ghost");
  assert.equal(human.body.visible, false, "a headless rig must not display a stand-in");
  assert.equal(human.skin.geometry.attributes.position, undefined);
  human.setStyle("quartermaster");
  assert.equal(human.team, "bravo", "a style change keeps the team");
  human.setStyle("quartermaster", "alpha");
  assert.equal(human.team, "alpha");

  const actor = (extra) => ({
    pos: { x: 0, y: 0, z: 0 }, feet: 0, yaw: 0, alive: true, mode: "patrol", speed: 0,
    fwd: { x: 1, y: 0, z: 0 }, ...extra,
  });
  const body = createOperator();
  updateHumanShell(body, 1 / 60, actor({ archetype: "raider", hunter: { id: "h1", team: "alpha", archetype: "sentinel" } }));
  assert.deepEqual([body.style, body.team], ["sentinel", "alpha"], "a hunter bot wears its archetype look in its team colour");
  updateHumanShell(body, 1 / 60, actor({ archetype: "heavy", hunter: { id: "h2", team: "bravo", archetype: "vanguard", character: "warden" } }));
  assert.deepEqual([body.style, body.team], ["warden", "bravo"], "a seat with a chosen class shows that class");
  updateHumanShell(body, 1 / 60, actor({ archetype: "scav", look: { style: "ghost", team: 0x33ffaa } }));
  assert.deepEqual([body.style, body.team], ["ghost", 0x33ffaa], "an explicit look wins");
  updateHumanShell(body, 1 / 60, actor({ archetype: "elite" }));
  assert.ok(body.body.visible);
  assert.equal(body.skin.geometry, buildRobotGeometry("elite"));
  assert.equal(body.style, "elite", "garrison actors follow their difficulty grade");
});
