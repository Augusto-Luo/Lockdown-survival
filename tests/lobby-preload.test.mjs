import test from "node:test";
import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import { loadBuffer } from "../src/app/preload.js";
import { SQUAD_ROLES } from "../src/enemies/bodies/operator-palette.js";
import { squadMeshUrl } from "../src/enemies/bodies/squad-models.js";
import { KITS } from "../src/raid/kits.js";
import { portraitPose } from "../src/ui/portrait-poses.js";
import { fetchSquad, squadFiles, squadProgress } from "../src/ui/squad-preload.js";
import { ARSENAL, weaponUrl } from "../src/weapons/arsenal.js";

const baseURI = "http://localhost/game/";
globalThis.document = { baseURI };
const settle = () => new Promise((done) => setTimeout(done, 5));

test("the title fetches everything the lobby's portrait can show", async () => {
  const urls = new Set(squadFiles().map((file) => file.url));
  for (const [team, squad] of ["wolves", "hounds"].entries()) {
    for (const role of SQUAD_ROLES) assert.ok(urls.has(squadMeshUrl(squad, role)), `${squad}/${role}`);
    for (let seat = 0; seat < 3; seat++) for (const kit of KITS) {
      const { prop } = portraitPose(team, seat, kit.primary); // the Hounds hold a display gun of their own
      const url = prop ? squadMeshUrl("hounds", prop) : weaponUrl(ARSENAL.find((def) => def.id === kit.primary));
      assert.ok(urls.has(url), `${squad} seat ${seat}, ${kit.id}: ${url}`);
    }
  }
  for (const url of urls) await access(new URL("../public/" + url.slice(baseURI.length), import.meta.url));
});

test("each file is downloaded once, quietly, and one that failed is asked for again at the login", async (t) => {
  const files = squadFiles().map((file) => file.url);
  const asked = [];
  let broken = files[0];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    asked.push([url, options?.priority]);
    return url === broken ? new Response(null, { status: 503 }) : new Response(new Uint8Array(8));
  });

  Object.defineProperty(globalThis, "navigator", { value: { connection: { saveData: true } }, configurable: true });
  fetchSquad();
  assert.equal(asked.length, 0, "not ahead of time on a connection that saves data");
  globalThis.navigator.connection.saveData = false;

  fetchSquad();
  await settle();
  assert.deepEqual(asked.map(([url]) => url).sort(), [...files].sort());
  assert.ok(asked.every(([, priority]) => priority === "low"));
  assert.ok(squadProgress() < 1);

  broken = null;
  fetchSquad({ now: true });
  await settle();
  assert.deepEqual(asked.slice(files.length), [[files[0], "auto"]]);
  assert.equal(squadProgress(), 1);

  // The lobby's loader takes the bytes that are here.
  assert.equal((await loadBuffer(files[1])).byteLength, 8);
  fetchSquad({ now: true });
  await settle();
  assert.equal(asked.length, files.length + 1);
});
