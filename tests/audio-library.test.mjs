import test from "node:test";
import assert from "node:assert/strict";

test("combat sounds are registered in the real mixer without import-time failures", async () => {
  const { Go } = await import("../src/audio/library.js");
  for (const id of ["shot_ar", "shot_smg", "shot_burst", "shot_volley", "shot_dmr", "shot_shotgun", "shot_pistol", "shot_energy", "human_step", "human_gear", "human_radio", "human_down"]) {
    assert.equal(typeof Go[id]?.gen, "function", `${id} is not registered`);
    assert.ok(Go[id].sr > 0);
  }
  await import("../src/audio/audio.js");
});
