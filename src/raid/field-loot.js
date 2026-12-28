// Everything in a hunt that can be taken with the hands: the drawers, lockers and cases of the
// place itself (src/world/loot-spots.js), the radio each of the dead leaves behind, and what the
// player put down. It owns the things and where they are; src/raid/raid.js decides what F does.
//
// A radio appears where a body came apart (src/effects/dissolve.js), its thin light in the colour of
// the best thing in it. A time core has no body of its own: the rules say where it lies, and the
// box nearest to that place holds it. A core that comes down where nobody died (its carrier is only
// down, or gave it up) gets a radio of its own. What a box shows of cores is read off the rules
// every frame, so one that somebody else took is gone from it on every page.
//
// Who has a box open and what is left in it is one answer for the whole match: the ledger's
// (src/raid/loot-ledger.js). So every box has a key all pages make alike, and `apply` puts what the
// ledger says on the things that stand here.
import { createDeathRadio, createGroundItem, gradeOf } from "./drop-models.js";
import { mountStash } from "./stash-models.js";
import { coreItemId, coreTitle, itemDef } from "./items.js";
import { titleDef } from "../match/bounty-config.js";
import { DISSOLVE } from "../effects/dissolve.js";

export const FIELD = {
  coreReach: 2, // metres: a core this near a box is in it
  coreWait: 0.8, // seconds a core waits for the body it fell from before it gets a box of its own
  apart: 0.75, // metres between two boxes
  spent: 6, // seconds an emptied radio stays
  shown: 95, // metres: further off nothing loose is drawn
};
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const isCore = (entry) => itemDef(entry.id)?.kind === "core";

// physics: for the ground under things. roll(table, seedKey): what one of the dead had on them.
// peek(key): what the ledger has on a box, if anything.
export function createFieldLoot({ parent, physics, roll, peek = () => null, models = { createDeathRadio, createGroundItem, mountStash, gradeOf } }) {
  const stashes = [], radios = [], loose = [], pending = [], held = [];
  const waiting = new Map(); // core id -> seconds it has lain there without a box
  let serial = 0, open = null;

  function floor(pos) {
    const y = physics?.groundHeight?.(pos.x, pos.z, pos.y + 0.6);
    return Number.isFinite(y) && Math.abs(pos.y - y) < 12 ? y : pos.y;
  }

  // ---------------------------------------------------------------- the place's own containers

  function place(points) {
    for (const [index, point] of points.entries()) {
      const stash = models.mountStash(point, parent);
      Object.assign(stash, { key: `stash:${point.id}`, spot: "stash", seedKey: `crate:${index}`, out: point.out || null, loot: null, spent: false, taken: false });
      stashes.push(stash);
    }
  }

  // ---------------------------------------------------------------- radios

  function regrade(radio) {
    const core = radio.loot.find(isCore);
    radio.model.setGrade(radio.loot.length ? models.gradeOf(radio.loot) : null, core ? titleDef(coreTitle(core.id))?.colour ?? null : null);
  }

  // Beside a box that already stands there, not in it.
  function clearOf(pos) {
    const at = { x: pos.x, y: pos.y, z: pos.z };
    for (let turn = 0; turn < 6 && radios.some((radio) => flat(radio.pos, at) < FIELD.apart); turn++) {
      const angle = turn * 1.05 + radios.length;
      at.x = pos.x + Math.cos(angle) * FIELD.apart;
      at.z = pos.z + Math.sin(angle) * FIELD.apart;
    }
    at.y = floor(at);
    return Math.abs(at.y - pos.y) > 1 ? { x: pos.x, y: floor(pos), z: pos.z } : at;
  }

  // `name`: whose it is, or which core it was made for; the same on every page.
  function addRadio(name, pos, loot, bare = false) {
    const model = models.createDeathRadio(), at = clearOf(pos);
    model.group.position.set(at.x, at.y, at.z);
    model.group.rotation.y = (++serial * 2.4) % (Math.PI * 2);
    parent.add(model.group);
    const radio = { key: `radio:${name ?? serial}`, spot: "radio", label: "便携电台", code: "FIELD RADIO // RECOVERED", model, loot, bare, pos: at,
      mark: { x: at.x, y: at.y + 0.3, z: at.z }, out: null, idle: 0, spent: false, taken: false };
    radios.push(radio);
    regrade(radio);
    const known = peek(radio.key); // somebody was at it before it stood here
    if (known) apply(known);
    return radio;
  }

  function dropRadio(radio) {
    radios.splice(radios.indexOf(radio), 1);
    parent.remove(radio.model.group);
    radio.model.dispose();
  }

  /** Somebody is dead: what they had on them comes out when the body does (`fallen`). */
  function killed({ enemy, pos, table, seedKey = null }) {
    pending.push({ enemy, pos: { x: pos.x, y: pos.y, z: pos.z }, table, seedKey, t: 0 });
  }

  /** The body came apart at `pos`. */
  function fallen(enemy, pos) {
    const index = pending.findIndex((entry) => entry.enemy === enemy);
    if (index < 0) return null;
    const [entry] = pending.splice(index, 1), at = pos || entry.pos, loot = roll(entry.table, entry.seedKey);
    // A core that came down first is already in a box here: the rest goes in with it.
    const name = entry.seedKey?.replace("drop:", "") ?? null;
    const near = radios.find((radio) => radio.bare && radio !== open && !radio.taken && flat(radio.pos, at) < FIELD.coreReach);
    if (!near) return addRadio(name, at, loot);
    near.bare = false;
    if (name) near.key = `radio:${name}`;
    near.loot.push(...loot);
    regrade(near);
    const known = peek(near.key);
    if (known) apply(known);
    return near;
  }

  // ---------------------------------------------------------------- time cores

  // cores: rules.state.cores. Returns whether the box that is open now shows something else.
  function syncCores(cores, dt) {
    let changed = false;
    held.length = 0;
    for (const core of cores) {
      if (core.state !== "ground") {
        waiting.delete(core.id);
        continue;
      }
      const id = coreItemId(core.title);
      let box = null;
      for (const radio of radios)
        if (flat(radio.pos, core.pos) < FIELD.coreReach && Math.abs(radio.pos.y - core.pos.y) < 6 && (!box || flat(radio.pos, core.pos) < flat(box.pos, core.pos))) box = radio;
      if (!box) {
        const t = (waiting.get(core.id) || 0) + dt;
        waiting.set(core.id, t);
        if (t < FIELD.coreWait || pending.some((entry) => flat(entry.pos, core.pos) < FIELD.coreReach)) continue;
        box = addRadio(core.id, core.pos, [], true);
      }
      held.push(box, id);
      if (box.loot.some((entry) => entry.id === id)) continue;
      box.loot.unshift({ id, qty: 1 });
      box.spent = false;
      regrade(box);
      changed ||= box === open;
    }
    // and out of every box it is not in any more
    for (const radio of radios) {
      for (let i = radio.loot.length - 1; i >= 0; i--) {
        const { id } = radio.loot[i];
        if (!isCore(radio.loot[i]) || lies(radio, id)) continue;
        radio.loot.splice(i, 1);
        regrade(radio);
        changed ||= radio === open;
      }
    }
    return changed;
  }
  function lies(radio, id) {
    for (let i = 0; i < held.length; i += 2) if (held[i] === radio && held[i + 1] === id) return true;
    return false;
  }

  // ---------------------------------------------------------------- loose things

  /**
   * Where items put down around `pos` come to lie, each as itself: [{ key, items, place }] for the
   * ledger, which has them appear (`apply`). `owner` and a count name them. clear(from, to): whether
   * a place is open.
   */
  function putDown(items, pos, { yaw = 0, clear = () => true, owner = "player" } = {}) {
    const placed = [];
    for (const entry of items) {
      let at = null;
      for (let turn = 0; turn < 9 && !at; turn++) {
        // in front of whoever drops it first, then further round
        const angle = yaw + (turn % 2 ? 1 : -1) * Math.ceil(turn / 2) * 0.7, reach = 0.85;
        const spot = { x: pos.x - Math.sin(angle) * reach, y: pos.y, z: pos.z - Math.cos(angle) * reach };
        if (loose.some((other) => flat(other.pos, spot) < 0.5 && Math.abs(other.pos.y - spot.y) < 1) || placed.some(({ place }) => flat(place, spot) < 0.5)) continue;
        if (!clear({ x: pos.x, y: pos.y + 0.5, z: pos.z }, { x: spot.x, y: pos.y + 0.5, z: spot.z })) continue;
        spot.y = floor(spot);
        if (Math.abs(spot.y - pos.y) < 1) at = spot;
      }
      at ||= { x: pos.x, y: floor(pos), z: pos.z };
      const short = (value) => Math.round(value * 100) / 100;
      placed.push({ key: `loose:${owner}:${++serial}`, items: [{ ...entry }],
        place: { x: short(at.x), y: short(at.y), z: short(at.z), yaw: short(yaw + 0.6 + (serial * 1.7) % 1.2) } });
    }
    return placed;
  }

  function lay(key, [entry], { x, y, z, yaw }) {
    const model = models.createGroundItem(entry.id, { qty: entry.qty });
    model.group.position.set(x, y, z);
    model.group.rotation.y = yaw;
    parent.add(model.group);
    const thing = { key, spot: "loose", label: itemDef(entry.id).name, model, loot: [{ ...entry }], pos: { x, y, z },
      mark: { x, y: y + 0.12, z }, out: null, taken: false };
    loose.push(thing);
    return thing;
  }

  function remove(thing) {
    const index = loose.indexOf(thing);
    if (index < 0) return;
    loose.splice(index, 1);
    parent.remove(thing.model.group);
    thing.model.dispose();
  }

  // ---------------------------------------------------------------- opened and shut

  function opened(box) {
    open = box;
    box.spent = false;
    (box.spot === "stash" ? box : box.model).setOpened(true);
  }

  // Taken empty it has nothing more to offer; with something left it can be gone back to.
  function shut(box) {
    if (open === box) open = null;
    box.spent = Boolean(box.loot) && !box.loot.length;
    if (box.spot === "stash") return void box.setEmpty(box.spent);
    regrade(box);
    if (!box.spent) box.model.setOpened(false);
  }

  const find = (key) => stashes.find((box) => box.key === key) || radios.find((box) => box.key === key) || loose.find((box) => box.key === key) || null;

  /**
   * What the ledger says of one box, on the box: a thing put down or picked up, a drawer somebody
   * else has their hands in or has emptied. mine: this page's player is the one who has it open.
   * Returns the box when somebody else has just opened it.
   */
  function apply({ key, holder, items, place }, mine = false) {
    let box = find(key);
    if (place) {
      if (!items?.length) box && remove(box);
      else if (!box) box = lay(key, items, place);
      else if (box !== open) box.loot.splice(0, box.loot.length, ...items.map((entry) => ({ ...entry })));
      if (box) box.taken = Boolean(holder) && !mine;
      return null;
    }
    if (!box) return null;
    const theirs = Boolean(holder) && !mine, before = box.taken;
    box.taken = theirs;
    if (box !== open && items) {
      box.loot ||= [];
      box.loot.splice(0, box.loot.length, ...box.loot.filter(isCore), ...items.map((entry) => ({ ...entry })));
      if (box.spot === "radio") regrade(box);
    }
    if (theirs && !before) {
      (box.spot === "stash" ? box : box.model).setOpened(true);
      return box;
    }
    if (!theirs && box !== open && (before || items)) {
      // it has been open, whether or not this page saw it; one nobody got into is shut again
      if (box.spot === "stash") box.setOpened(Boolean(items));
      shut(box);
    }
    return null;
  }

  /** What F could be for right now, added to `out`: a box with something in it, a thing on the floor. Not one somebody else has open. */
  function targets(out) {
    for (const stash of stashes) if (!stash.spent && !stash.taken) out.push(stash);
    for (const radio of radios) if (radio.loot.length && !radio.taken) out.push(radio);
    for (const thing of loose) if (!thing.taken) out.push(thing);
    return out;
  }

  function update(dt, { cores = [], eye = null } = {}) {
    for (let i = pending.length - 1; i >= 0; i--) {
      const entry = pending[i];
      // (a body that never says it came apart was taken out of the world; one shot out of the air
      // falls first)
      if ((entry.t += dt) > DISSOLVE.delay + 3) fallen(entry.enemy, null);
    }
    const changed = syncCores(cores, dt);
    for (const stash of stashes) stash.update(dt);
    for (let i = radios.length - 1; i >= 0; i--) {
      const radio = radios[i], distance = eye ? Math.hypot(eye.x - radio.pos.x, eye.y - radio.pos.y, eye.z - radio.pos.z) : 0;
      radio.model.group.visible = distance < FIELD.shown;
      if (radio.model.group.visible) radio.model.update(dt, distance);
      radio.idle = radio.loot.length || radio === open || radio.taken ? 0 : radio.idle + dt;
      if (radio.idle > FIELD.spent) dropRadio(radio);
    }
    for (const thing of loose) thing.model.group.visible = !eye || Math.hypot(eye.x - thing.pos.x, eye.z - thing.pos.z) < FIELD.shown;
    return changed;
  }

  function clear() {
    for (const stash of stashes.splice(0)) stash.dispose();
    for (const radio of [...radios]) dropRadio(radio);
    for (const thing of [...loose]) remove(thing);
    pending.length = held.length = 0;
    waiting.clear();
    open = null;
  }

  return { stashes, radios, loose, pending, place, killed, fallen, putDown, apply, find, opened, shut, targets, update, clear };
}
