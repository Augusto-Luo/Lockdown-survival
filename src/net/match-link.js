// One match shared by the pages of a room: what each page tells the others while it runs.
//
// Who settles what (no page is trusted less than another: there is no anti-cheat here, the split
// only keeps every decision in one place and the wait for it off the player's own screen):
//   every page     its own player: movement, shots and what they hit, its own health and armour.
//                  A hit on a body somebody else owns is sent to that owner; the shooter's screen
//                  has already shown the hit.
//   the host       (the room's `host`, src/net/room.js) every body no human plays: the garrison,
//                  the elites, the Boss and the bots in empty seats. Their AI runs on that page only.
//                  And the referee: the one real src/match/bounty-rules.js; the other pages hold a
//                  mirror of it, fed by the host's snapshots, and replay the events it announces.
//
// On the wire a seat has one name for everybody ("alpha-2", a garrison unit "patrol-3"); on its
// own page a human is always "player". Ids are rewritten at this edge (swapIds) and nowhere else.
//
// Messages are arrays, [match number, type, ...]:
//   from any page   p  own state, 20 a second     s  a shot (for the tracer and the sound)
//                   G  grenade contact (feedback only, privately to the thrower)
//                   P  the ring of one pulled (a sound)
//                   g  a grenade thrown           h  a hit on a body the receiver owns
//                   L  "my health ran out" (to the host, which answers with an event)
//                   x  "I am out of this match"   hi "I am here" (to the host, late or not)
//                   c  "I take this time core out of its box" (to the host)
//                   d  "I put this time core down" (to the host)
//                   b  "I open / change / shut this box", "I put this down" (to the host)
//   from the host   o  the units it drives, by index       w  where those are, 10 a second
//                   r  the rules, 5 a second                e  the rules after something happened,
//                   k  a garrison unit died                    with the events that happened
//                   f  one of its units fired              t  garrison warning to the target only
//                   B  boxes: who has them open and what is left in them (src/raid/loot-ledger.js)
//
// A body somebody else owns is a puppet here: `body.remote` (src/enemies/drone.js) with
//   drive(body, dt)   put it where its owner's reports say it was a moment ago (sync.js createTrack)
//   hit(body, info)   send the hit to the owner
//   owner, player     the room player who owns it; whether that is a human's own body
import { Vector3 } from "../vendor/three-r180.js";
import { FLAG, createTrack, matchDigest, packFlags, round2, round3, seatId, swapIds } from "./sync.js";
import { confirmFragHit } from "../combat/combat.js";
import { shieldUp } from "../enemies/shield.js";
import { startle } from "../enemies/hanging.js";

const PLAYER = "player";
const SELF_EVERY = 1 / 20, WORLD_EVERY = 1 / 10, RULES_EVERY = 1 / 5;
const REFRESH = 1; // a unit that has not changed is still told once in this many seconds
const SILENT = 12, SILENT_AT_START = 40; // seconds without a word before the host plays a human's seat
const wallClock = () => performance.now() / 1000;
const xyz = (v) => [round2(v.x), round2(v.y), round2(v.z)];
const unit = (v) => [round3(v.x), round3(v.y), round3(v.z)];
const vec = (a) => (Array.isArray(a) && a.length === 3 && a.every(Number.isFinite) ? new Vector3(a[0], a[1], a[2]) : null);

const ON_THE_GROUND = new Set(["revive", "take", "pickup"]);

// hooks (src/raid/raid.js):
//   event(type, payload)            the host's rules announced something (a guest replays it)
//   hurt(amount, attackerId, from, headshot)  somebody hit this page's player
//   replaced()                      the host plays this page's seat now
//   active()                        this page's player is alive and in the match
//   revive(id)                      the rules say this seat is up and its body here is not (3v3 对抗)
//   loot()                          this page's ledger of boxes, or null (3v3 对抗 has none)
//   muster()                        put the squads there that the rules have by now and this page has not
// clock: seconds on this page's own clock (a test brings its own).
export function createMatchLink(context, { channel, me, setup, hooks, clock: now = wallClock }) {
  const { events, player } = context;
  const match = setup.match, hostId = setup.host, host = hostId === me;
  const seatOf = new Map(); // room player -> seat, as the wire calls it
  for (const team of setup.teams) {
    team.members.forEach((member, index) => {
      if (member.kind === "human") seatOf.set(member.id, seatId(team.id, index));
    });
  }
  const SELF = seatOf.get(me);
  const out = (value) => swapIds(value, PLAYER, SELF);
  const inn = (value) => swapIds(value, SELF, PLAYER);

  let roster = null, rules = null, live = false, ended = false, replaying = false, startedAt = 0;
  let intent = false, weaponId = null, unsubscribe = null, restoreToss = null;
  const offs = [];
  const remotes = new Map(); // local id -> { entry, remote }
  const table = { version: 0, ids: [], bodies: [], last: [], index: new Map() }; // host: the units it drives
  const theirs = { version: -1, ids: [] }; // guest: the host's table
  const outbox = []; // host: events waiting for the frame's flush
  const next = { self: 0, world: 0, rules: 0 };
  const status = { role: host ? "host" : "guest", sent: 0, received: 0, digest: null, hostDigest: null, mismatch: false, worldAt: 0, rulesAt: 0 };
  const scratch = new Vector3(), end = new Vector3();

  function send(message, to = null) {
    if (ended) return;
    status.sent++;
    channel.send([match, ...message], to);
  }
  const heldOf = (from) => {
    const held = remotes.get(inn(seatOf.get(from)));
    return held && held.remote.owner === from ? held : null;
  };

  // Neither killed nor out of the match alive.
  const playing = (id) => !["dead", "gone"].includes(rules.statusOf(id));

  // ---------------------------------------------------------------- puppets

  // What somebody holding interact is doing with their hands: 1 kneels over something on the
  // ground, 2 works at something at hand height, 0 there is nothing there to work on.
  function workKind(id) {
    const prompt = rules?.prompt?.(id);
    return !prompt || prompt.passive ? 0 : ON_THE_GROUND.has(prompt.kind) ? 1 : 2;
  }

  function puppet(entry, owner, isPlayer) {
    const track = createTrack({ delay: isPlayer ? 0.1 : 0.15 });
    const at = {};
    const remote = {
      owner, player: isPlayer, track, flags: 0, heardAt: 0,
      drive(body) {
        if (!track.sample(now(), at)) return true; // not heard from yet: it stands where it was put down
        body.pos.set(at.x, at.y, at.z);
        body.yaw = at.yaw;
        body.tpitch = at.pitch;
        body.anim.crouch = body.downed || at.flags & FLAG.crouch ? 1 : 0;
        body.anim.sprint = Boolean(at.flags & FLAG.sprint);
        body.anim.reload = at.flags & FLAG.reload ? 0.5 : 0; // that it reloads, not how far along it is
        body.anim.air = Boolean(at.flags & FLAG.air);
        body.anim.interact = at.flags & FLAG.interact ? workKind(entry.id) : 0;
        body.anim.aiming = Boolean(at.flags & FLAG.aim);
        body.torch = Boolean(at.flags & FLAG.light);
        body.flicker = Boolean(at.flags & FLAG.flicker);
        // Awake there: it wakes here. One this page shot has already begun (src/enemies/drone.js).
        if (body.hang?.asleep && !(at.flags & FLAG.hang)) startle(body);
        // a ranking unit's shield stands or has shattered as its owner says (src/enemies/shield.js)
        const shield = body.shield, standing = Boolean(at.flags & FLAG.shield);
        if (shield && !shield.broken && shield.up !== standing) {
          shield.up = standing;
          if (!standing) {
            shield.broken = true;
            shield.burst = 1;
            shield.hp = 0;
          }
          events.emit("enemy:shield", { enemy: body, pos: body.pos, raised: standing, broke: !standing, remote: true });
        }
        return true;
      },
      hit(body, info) { reportHit(entry, info); },
    };
    remotes.set(entry.id, { entry, remote });
    return remote;
  }

  // Called for every unit as the match deploys (src/enemies/hunter-bots.js), before begin().
  function adopt(entry) {
    const human = entry.human && seatOf.has(entry.human) ? entry.human : null;
    if (human) entry.body.remote = puppet(entry, human, true);
    else if (!host) entry.body.remote = puppet(entry, hostId, false);
  }

  // A hit this page dealt to a body somebody else owns. Only the shooter's own page reports it.
  function reportHit(entry, info) {
    const attacker = info.attacker ? info.attacker.hunt?.id : PLAYER;
    if (!attacker || (info.attacker && (!host || info.attacker.remote))) return;
    send(["h", out(entry.id), round2(info.amount), info.penetration || 0, info.part || "body",
      info.point ? xyz(info.point) : null, info.dir ? unit(info.dir) : null, out(attacker)], entry.body.remote.owner);
  }

  // ---------------------------------------------------------------- the host's units

  function rebuildTable() {
    table.version++;
    table.ids = [];
    table.bodies = [];
    table.last = [];
    table.index.clear();
    for (const entry of roster.list) {
      const body = entry.body;
      if (!body?.hunt || body.remote) continue;
      table.index.set(entry.id, table.ids.length);
      table.ids.push(entry.id);
      table.bodies.push(body);
      table.last.push(null);
    }
  }
  const announceTable = (to = null) => send(["o", table.version, out(table.ids), status.digest], to);

  function sendWorld(t) {
    const message = ["w", table.version, round3(t)];
    table.bodies.forEach((body, index) => {
      const flags = packFlags({ crouch: body.anim.crouch > 0.5, sprint: body.anim.sprint, downed: body.downed, dead: !body.alive, reload: body.anim.reload > 0, aim: body.mode === "engage", interact: Boolean(body.anim.interact), shield: shieldUp(body), armored: body.armorDurability > 0,
        light: body.torch, flicker: body.flicker, hang: body.hang?.asleep });
      const x = round2(body.pos.x), y = round2(body.pos.y), z = round2(body.pos.z), yaw = round3(body.yaw), hp = Math.max(0, Math.ceil(body.hp));
      const last = table.last[index];
      const gone = flags & FLAG.dead && last && last.flags & FLAG.dead; // what becomes of the dead is not news
      if (last && t - last.t < REFRESH && (gone || (last.flags === flags && last.hp === hp &&
          Math.abs(last.x - x) < 0.02 && Math.abs(last.y - y) < 0.02 && Math.abs(last.z - z) < 0.02 && Math.abs(last.yaw - yaw) < 0.02))) return;
      table.last[index] = { t, x, y, z, yaw, flags, hp };
      message.push(index, x, y, z, yaw, flags, hp);
    });
    if (message.length > 3) send(message);
  }

  // A human's seat goes to the host's AI: they left the room, said they were out, or went silent.
  function takeover(id) {
    const held = remotes.get(id);
    if (!host || !held || !held.remote.player) return;
    const { entry } = held;
    remotes.delete(id);
    hooks.loot?.()?.leave(id); // nobody is at the box they had open any more
    entry.body.remote = null;
    entry.human = null;
    if (entry.body.hunt) entry.body.hunt.thinkAt = 0;
    // Human snapshots only include the visible weapon. On disconnect, resume
    // the issued pair even if the last snapshot showed a looted third gun.
    const body = entry.body;
    if (body.pair && body.hunt) {
      const id = body.weaponId === "revolver" ? "revolver" : "lever";
      body.setWeapon?.(id);
      body.weaponId = id;
      body.issuedWeapon = body.pair[id].gun;
      body.hunt.magRounds = body.pair[id].used;
    }
    rebuildTable();
    announceTable();
  }

  // 3v3 对抗: one seat has a body again (hunter-bots.js respawn; it came through adopt()). The
  // host's table names the new body and a human gets the usual grace before a silent seat is
  // taken over; on a guest's page a seat the host already drives stays the host's.
  function revived(id) {
    if (!live) return;
    const held = remotes.get(id);
    if (host) {
      if (held?.remote.player) held.remote.heardAt = now();
      rebuildTable();
      announceTable();
    } else if (held && theirs.ids.includes(id) && held.remote.owner !== hostId) Object.assign(held.remote, { owner: hostId, player: false });
  }

  // More of the garrison has turned up in the middle of the match (hunter-bots.js muster; they came
  // through adopt()): the host's table names them, and from then on its reports move them.
  function reinforced() {
    if (!live || !host) return;
    rebuildTable();
    announceTable();
  }

  // ---------------------------------------------------------------- what other pages show of a shot

  function showShot(body, origin, dir, weapon, muzzle = null) {
    if (!muzzle) {
      muzzle = scratch.copy(body.pos);
      muzzle.y += body.crouching ? 0.95 : 1.35;
      muzzle.addScaledVector(dir, 0.6);
    }
    const wall = context.physics.raycast(origin, dir, 250);
    end.copy(origin).addScaledVector(dir, wall?.dist ?? 250);
    context.fx?.tracer?.(muzzle, end, { color: 16760944, speed: 260, width: 0.035 });
    context.fx?.muzzleFlash?.(muzzle, dir, { scale: 0.9 });
    context.render?.lightPool?.flash(muzzle, 16756832, 22, 7, 0.05);
    replaying = true;
    try {
      events.emit("enemy:fire", { enemy: body, pos: muzzle, dir, type: "hound", weapon: weapon || undefined });
    } finally {
      replaying = false;
    }
  }

  // ---------------------------------------------------------------- incoming

  const handlers = {
    p(from, [, , t, x, y, z, yaw, pitch, flags, hp, weapon]) {
      const held = heldOf(from);
      if (!held || ![t, x, y, z, yaw].every(Number.isFinite)) return;
      const { remote, entry } = held, body = entry.body;
      remote.track.push(t, now(), { x, y, z, yaw, pitch: Number(pitch) || 0, flags: flags | 0 });
      remote.flags = flags | 0;
      remote.armored = Boolean(flags & FLAG.armored);
      remote.heardAt = now();
      if (Number.isFinite(hp) && body.alive && !body.downed) body.hp = Math.max(1, Math.min(1, hp / 100) * body.maxHp);
      if (typeof weapon === "string" && weapon !== body.weaponId) body.setWeapon?.(weapon);
    },
    s(from, data) {
      const held = heldOf(from), origin = vec(data[2]), dir = vec(data[3]);
      if (!held || !origin || !dir || !held.entry.body.alive) return;
      showShot(held.entry.body, origin, dir, typeof data[4] === "string" ? data[4] : null);
      if (host) context.enemies?.alert?.(scratch.copy(held.entry.body.pos)); // the host's units hear it
    },
    t(from, [, , version, index, action]) {
      if (host || from !== hostId || version !== theirs.version || !hooks.active()) return;
      if (action !== "entry" && action !== "lock") return;
      const enemy = remotes.get(theirs.ids[index])?.entry.body;
      if (enemy?.alive && !enemy.hunter) events.emit("enemy:threat", { enemy, action });
    },
    f(from, data) {
      const held = from === hostId && remotes.get(theirs.ids[data[2]]);
      const muzzle = vec(data[3]), dir = vec(data[4]);
      if (!held || !muzzle || !dir || !held.entry.body.alive) return;
      const weapon = data[5] === "lever" || data[5] === "revolver" ? data[5] : null;
      if (weapon && held.entry.body.weaponId !== weapon) held.entry.body.setWeapon?.(weapon);
      showShot(held.entry.body, muzzle, dir, weapon, muzzle);
    },
    g(from, data) {
      const start = vec(data[3]), dir = vec(data[4]), target = vec(data[5]);
      if (!start || (!dir && !target) || typeof data[6] !== "string") return;
      replaying = true;
      try {
        const by = inn(data[6]), body = roster.get(by)?.body;
        if (body?.remote) body.throwT = 1; // the arm that threw it
        context.throwables.toss({ kind: data[2], from: start, dir, target, by });
      } finally {
        replaying = false;
      }
    },
    // a ring pulled: heard from where the thrower stands
    P(from, [, , kind, id]) {
      const by = inn(id), body = roster.get(by)?.body;
      if (!body?.remote || body.alive === false || !context.throwables) return;
      replaying = true;
      try {
        events.emit("throwable:pin", { kind, by, pos: scratch.copy(body.pos).setY(body.pos.y + 1.3).clone() });
      } finally {
        replaying = false;
      }
    },
    G(from, [, , material]) {
      if (!heldOf(from) || !["flesh", "armor", "shield"].includes(material)) return;
      confirmFragHit(events, material, true);
    },
    h(from, data) {
      const victim = inn(data[2]), amount = Number(data[3]), attacker = inn(data[8]);
      if (!(amount > 0) || typeof attacker !== "string") return;
      const by = roster.get(attacker)?.body || null;
      if (victim === PLAYER) {
        hooks.hurt(amount, attacker, by?.pos || vec(data[6]), data[5] === "weak");
        return;
      }
      const body = roster.get(victim)?.body;
      if (!host || !by || !body?.hunt || body.remote) return; // not mine (any more)
      const penetration = Number(data[4]) || 0;
      body.damage(penetration ? { amount, penetration } : amount, vec(data[6]) || body.pos.clone(), vec(data[7]), data[5] === "weak" ? "weak" : "body", by);
    },
    L(from, data) {
      const held = host && heldOf(from);
      if (held) rules.lethal(held.entry.id, { cause: typeof data[2] === "string" ? inn(data[2]) : "combat", headshot: data[3] === true });
    },
    c(from, data) {
      const held = host && heldOf(from);
      if (held && typeof data[2] === "string") rules.takeCore?.(held.entry.id, data[2]);
    },
    d(from, data) {
      const held = host && heldOf(from);
      if (held && typeof data[2] === "string") rules.leaveCore?.(held.entry.id, data[2]);
    },
    b(from, [, , op, key, items, place]) {
      const held = host && heldOf(from);
      if (held) hooks.loot?.()?.request(held.entry.id, op, key, items, place);
    },
    B(from, data) {
      if (from === hostId) hooks.loot?.()?.receive(inn(data[2]));
    },
    x(from) {
      if (host && seatOf.has(from)) takeover(inn(seatOf.get(from)));
    },
    hi(from) {
      if (!host) return;
      announceTable(from);
      send(["r", out(rules.snapshot())], from);
      const boxes = hooks.loot?.()?.all();
      if (boxes?.length) send(["B", out(boxes)], from);
    },
    o(from, data) {
      if (host || from !== hostId || !Array.isArray(data[3])) return;
      theirs.version = data[2];
      theirs.ids = inn(data[3]);
      status.hostDigest = data[4];
      if (data[4] !== status.digest && !status.mismatch) {
        status.mismatch = true;
        console.warn(`[match-link] 本页的开局与房主不一致 (${status.digest} / ${data[4]})`);
      }
      for (const id of theirs.ids) {
        if (id === PLAYER) {
          hooks.replaced?.();
          continue;
        }
        const held = remotes.get(id);
        if (!held || held.remote.owner === hostId) continue;
        Object.assign(held.remote, { owner: hostId, player: false });
        held.remote.track.clear();
      }
    },
    w(from, data) {
      if (host || from !== hostId || data[2] !== theirs.version) return;
      const t = data[3], at = now();
      status.worldAt = at;
      for (let i = 4; i + 6 < data.length; i += 7) {
        const held = remotes.get(theirs.ids[data[i]]);
        if (!held || held.remote.owner !== hostId) continue;
        const body = held.entry.body, flags = data[i + 5] | 0;
        held.remote.track.push(t, at, { x: data[i + 1], y: data[i + 2], z: data[i + 3], yaw: data[i + 4], flags });
        held.remote.armored = Boolean(flags & FLAG.armored);
        if (flags & FLAG.dead) {
          if (body.alive) body.die("bot", null);
        } else if (body.alive && !body.downed) body.hp = data[i + 6];
      }
    },
    r(from, data) {
      if (host || from !== hostId) return;
      rules.restore(inn(data[2]));
      status.rulesAt = now();
      reconcile();
    },
    e(from, data) {
      if (host || from !== hostId) return;
      rules.restore(inn(data[2]));
      status.rulesAt = now();
      for (const [type, payload] of inn(data[3])) hooks.event(type, payload);
      reconcile();
    },
    k(from, data) {
      if (host || from !== hostId) return;
      const body = roster.get(inn(data[2]))?.body, killer = inn(data[3]);
      if (!body?.alive) return;
      const mine = killer === PLAYER, headshot = data[4] === true;
      body.die(mine ? "player" : "bot", mine ? null : roster.get(killer)?.body || null, headshot);
      if (mine) events.emit("player:hitEnemy", { enemy: body, part: headshot ? "weak" : "body", killed: true, weak: headshot });
    },
  };

  function receive(from, data) {
    if (ended || !Array.isArray(data) || data[0] !== match) return;
    status.received++;
    try {
      handlers[data[1]]?.(from, data);
    } catch (error) {
      console.error("[match-link] " + data[1], error);
    }
  }

  // What the mirror says of the hunters, on their bodies: heals anything a page missed while it
  // was still loading. A death that came with its event has already been dealt with by then.
  function reconcile() {
    hooks.muster?.();
    for (const { entry } of remotes.values()) {
      const body = entry.body;
      if (!body.hunter) continue;
      const state = rules.statusOf(entry.id);
      if (state === "dead") {
        if (body.alive) body.die("bot", null);
      } else if (state === "gone") {
        if (body.alive) context.enemies?.retire?.(body); // out by its squad's beacon
      } else if (!body.alive) hooks.revive?.(entry.id); // 3v3 对抗: put back while this page was not listening
      else if (body.downed !== (state === "downed")) body.setDowned(state === "downed");
    }
  }

  // ---------------------------------------------------------------- the match's own calls

  // parts: { roster, rules, sites, spot } — spot: where this page's player stands at the start.
  function begin(parts) {
    ({ roster, rules } = parts);
    const stamp = (entry) => {
      const pos = entry.id === PLAYER ? parts.spot : entry.body.pos;
      return `${out(entry.id)}@${Math.round(pos.x)},${Math.round(pos.z)}`;
    };
    status.digest = matchDigest(parts.sites, roster.list.map(stamp).sort());
    weaponId = parts.weapon || null;
    startedAt = now();
    live = true;
    unsubscribe = channel.subscribe(receive);
    // Grenades fly on every page: each one settles the blast for the bodies it owns.
    const throwables = context.throwables, toss = throwables.toss;
    throwables.toss = (spec) => {
      const thrown = toss(spec);
      if (thrown && !replaying) send(["g", spec.kind, xyz(spec.from), spec.dir ? unit(spec.dir) : null, spec.target ? xyz(spec.target) : null, out(spec.by)]);
      return thrown;
    };
    offs.push(events.on("throwable:pin", ({ kind, by }) => {
      if (!replaying) send(["P", kind, out(by)]);
    }));
    restoreToss = () => { throwables.toss = toss; };
    offs.push(events.on("frag:confirmed", ({ owner, material }) => {
      if (owner) send(["G", material], owner);
    }));
    offs.push(events.on("weapon:fire", (shot) => {
      if (!shot?.dir || !hooks.active()) return;
      weaponId = shot.weapon || weaponId;
      send(["s", xyz(shot.origin || player.eye), unit(shot.dir), shot.weapon || null]);
    }));
    offs.push(events.on("weapon:switch", (change) => { weaponId = change?.weapon || weaponId; }));
    if (host) {
      // A guest has no target AI. Forward the tell before the shot, privately,
      // without replaying a combat event or exposing another player's target.
      for (const [event, action] of [["enemy:spotted", "entry"], ["enemy:telegraph", "lock"]]) {
        offs.push(events.on(event, ({ enemy }) => {
          const target = enemy?.hunt?.target?.remote;
          if (!target?.player || enemy.remote || enemy.hunter) return;
          const index = table.index.get(enemy.hunt.id);
          if (index !== undefined) send(["t", table.version, index, action], target.owner);
        }));
      }
      offs.push(events.on("enemy:fire", (shot) => {
        const body = shot?.enemy, index = body && !body.remote ? table.index.get(body.hunt?.id) : undefined;
        if (replaying || index === undefined || !shot.pos || !shot.dir) return;
        const packet = ["f", index, xyz(shot.pos), unit(shot.dir)];
        if (body.pair) packet.push(body.weaponId);
        send(packet);
      }));
      // A hunter's death travels as the rules' own event; the garrison's has no other messenger.
      offs.push(events.on("enemy:killed", ({ enemy, killerId, victimId, headshot }) => {
        if (victimId && enemy?.hunt && !enemy.hunter) send(["k", out(victimId), killerId ? out(killerId) : null, headshot]);
      }));
      rebuildTable();
      announceTable();
    } else send(["hi"], hostId);
  }

  // The host's rules announced something: it goes out with this frame's flush.
  function announce(type, payload) {
    if (host && live) outbox.push([type, payload]);
  }
  function flush() {
    if (!host || !live || !outbox.length) return;
    send(["e", out(rules.snapshot()), out(outbox.splice(0))]);
    next.rules = now() + RULES_EVERY;
  }

  // Once a frame, before the rules take this frame's intents. `intents` gains what the remote
  // humans are holding (the host's rules read it); `wants` is this page's own held interact.
  function update(intents, wants = false) {
    if (!live) return;
    const t = now();
    intent = wants;
    flush(); // what happened since last frame goes before any word of where things are now
    if (t >= next.self && hooks.active()) {
      next.self = t + SELF_EVERY;
      const flags = packFlags({ crouch: player.crouching, sprint: player.sprinting, downed: player.downed, interact: intent, armored: context.raid?.armor?.durability > 0,
        reload: context.weapon?.state === "reloading", aim: context.weapon?.ads > 0.5, air: player.onGround === false && !player.climbing,
        light: player.torch, flicker: player.torchFlicker });
      send(["p", round3(t), ...xyz(player.pos), round3(player.yaw + Math.PI), round2(-player.pitch), flags,
        Math.round(100 * Math.max(0, player.health) / (player.maxHealth || 100)), weaponId]);
    }
    if (!host) return;
    for (const { entry, remote } of [...remotes.values()]) {
      if (!remote.player) continue;
      if (intents && remote.flags & FLAG.interact && t - remote.heardAt < 0.5) intents[entry.id] = { interact: true };
      const silence = remote.heardAt ? t - remote.heardAt > SILENT : t - startedAt > SILENT_AT_START;
      if (silence && playing(entry.id)) takeover(entry.id);
    }
    if (t >= next.world) {
      next.world = t + WORLD_EVERY;
      sendWorld(t);
    }
    if (t >= next.rules) {
      next.rules = t + RULES_EVERY;
      send(["r", out(rules.snapshot())]);
    }
  }

  // The room changed while the match runs. Returns "host" when the host is gone: the match is off.
  function onRoom(room) {
    if (!live) return null;
    if (!room.players[hostId]) return "host";
    if (host) for (const [human, seat] of seatOf) if (human !== me && !room.players[human]) takeover(inn(seat));
    return null;
  }

  function finish() {
    if (ended) return;
    flush();
    ended = true;
    live = false;
    unsubscribe?.();
    restoreToss?.();
    for (const off of offs.splice(0)) off();
  }

  return {
    host, me, seat: SELF, status,
    adopt, begin, update, flush, announce, onRoom, revived, reinforced,
    // This page's player ran out of health: the host says whether that is down or dead.
    lethal: (cause, headshot = false) => send(["L", typeof cause === "string" ? out(cause) : null, headshot], hostId),
    // This page's player reaches for a time core: the host says who got it.
    takeCore: (id) => send(["c", id], hostId),
    leaveCore: (id) => send(["d", id], hostId),
    // Boxes (src/raid/loot-ledger.js): a guest asks the host; the host tells everybody, or the one who asked.
    askBox: (op, key, items = null, place = null) => send(["b", op, key, items, place], hostId),
    tellBoxes(records, to = null) {
      const owner = to ? remotes.get(to)?.remote.owner : null;
      if (!to || owner) send(["B", out(records)], owner);
    },
    // Any human still in it (the host asks; a match nobody is playing is called off).
    get anyoneLeft() {
      // (3v3 对抗: nobody stays dead; a human counts until they have left, `rules.left`)
      return hooks.active() || [...remotes.values()].some(({ entry, remote }) => remote.player &&
        (rules.left ? !rules.left(entry.id) : playing(entry.id)));
    },
    // Out of the match for good while it goes on: the host's AI takes the seat.
    quit() {
      if (!host) send(["x"], hostId);
      finish();
    },
    end: finish,
    snapshot: () => ({
      ...status, seat: SELF, match, humans: seatOf.size, puppets: remotes.size, table: host ? table.ids.length : theirs.ids.length,
      worldAge: status.worldAt ? +(now() - status.worldAt).toFixed(2) : null,
    }),
  };
}
