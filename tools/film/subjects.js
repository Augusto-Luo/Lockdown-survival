import { createSurvey } from "./survey.js";
import * as T from "../../src/vendor/three-r180.js";
import { ARSENAL, buildWeaponModel } from "../../src/weapons/arsenal.js";
import { GLTFLoader } from "../../src/vendor/GLTFLoader.js";
import { MeshoptDecoder } from "../../src/vendor/meshopt_decoder.js";
import { engraving } from "./optics.js";

const clamp = (x) => Math.max(0, Math.min(1, x));
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));

export async function createSubjects(renderer, ctx) {
  const camera = new T.PerspectiveCamera(32, 16 / 9, 0.008, 2400);
  const metal = engraving(),
    hot = engraving();
  hot.inks("#ff6e12", "#fffd91");
  const gun = (id) =>
    buildWeaponModel(
      ARSENAL.find((x) => x.id === id),
      { allowProxy: false },
    );
  const [longshot, map] = await Promise.all([
    gun("longshot"),
    new GLTFLoader()
      .setMeshoptDecoder(MeshoptDecoder)
      .loadAsync("/campus/campus.glb"),
  ]);
  const rifle = new T.Group();
  rifle.add(longshot.root);
  const box = new T.Box3().setFromObject(longshot.root);
  longshot.root.position.sub(box.getCenter(new T.Vector3()));
  const pieces = [];
  longshot.root.traverse((part) => {
    if (!part.isMesh) return;
    part.material = pieces.length % 11 === 3 ? hot : metal;
    const i = pieces.length;
    part.updateWorldMatrix(true, false);
    const axis = new T.Vector3(
      Math.sin(i * 11) * 0.11,
      Math.sign(Math.sin(i * 37)) * (0.08 + 0.018 * (i % 7)),
      Math.cos(i * 7) * 0.09,
    );
    const inv = part.parent.matrixWorld.clone().invert();
    const delta = axis.applyMatrix4(inv).sub(new T.Vector3().applyMatrix4(inv));
    pieces.push({ part, home: part.position.clone(), delta });
  });
  const draw = (obj, pos, look, fov, cx = 1050, cy = 450, roll = 0) => {
    camera.position.set(...pos);
    camera.lookAt(...look);
    camera.rotateZ(roll);
    camera.fov = fov;
    camera.setViewOffset(1600, 900, 800 - cx, 450 - cy, 1600, 900);
    camera.updateProjectionMatrix();
    renderer.render(obj, camera);
    ctx.drawImage(renderer.domElement, 0, 0, 1600, 900);
  };
  return {
    survey: createSurvey(renderer, map.scene, camera, ctx),
    weapon(u, macro) {
      metal.inks("#ff2536", "#ffef49");
      const k = macro ? 0.04 : 0.92 * (1 - smooth((u - 0.1) / 0.67));
      for (const { part, home, delta } of pieces)
        part.position.copy(home).addScaledVector(delta, k);
      rifle.rotation.set(0.05 + 0.13 * u, -1.15 - 0.6 * u, 0.03, "YXZ");
      if (macro)
        draw(
          rifle,
          [0.68 - u * 0.96, 0.18, 0.33],
          [0.17 - u * 0.48, 0.066, 0],
          24,
          1100,
          440,
          -0.24,
        );
      else
        draw(
          rifle,
          [0.37 - u * 0.54, 0.16, 1.6 - u * 0.22],
          [0, 0, 0],
          33,
          983,
          440,
          -0.36 + 0.1 * u,
        );
    },
  };
}
