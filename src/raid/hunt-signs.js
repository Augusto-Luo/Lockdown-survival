// What a hunt tells the player, told in light and sound: nothing here has a word in it, on screen or
// anywhere. The rules announce, this decides who in the match may see or hear it, and plays it.
//   a Mini-Boss    nothing, until somebody finds it; its voice, its beats and its colour as it falls
//   an echo post   a slice of light towards the answer, and the answer's voice: closer together means nearer
//   a time core    in at a post, a bell for the whole map; the squad that did it gets one more echo;
//                  with enough of them in, the terminals at the gates come on with a clack
//   what hangs     a shriek as it comes awake (src/enemies/hanging.js), and the thud of it landing
//   our way out    a tick from its direction, faster and higher the closer we are; only for a squad that may leave
// Everything timed runs on the match's own clock, so every page of a networked match agrees.
import { BOUNTY, titleDef } from "../match/bounty-config.js";
import { ROPES } from "../world/ropes.js";

const BONE = 0xfff1c2;
const GATE_VOICE = 3; // hunt_tap's take for a gate; 0..2 are the Mini-Bosses
const HALL_BELOW = -9; // metres: under this the way out starts at a rope
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const mix = (a, b, k) => a + (b - a) * k;

// How deep each grade shrieks, and which takes it uses, first, second and third in a chorus
// (hunt_wake: 0 long, 1 bark + long, 2 and 3 the same, higher).
const SHRIEK = { boss: [0.6, [0, 1, 0]], elite: [0.76, [1, 0, 3]], guard: [0.92, [0, 3, 2]], heavy: [0.8, [0, 1, 2]], raider: [1, [2, 1, 0]], scav: [1.08, [3, 2, 1]] };
const CHORUS = 1.4; // seconds: whoever joins in within this of the last one stays under it

/** Seconds of the strokes of an echo: `beats` of them, again and again for `show` seconds, denser when nearer. */
export function echoBeats(beats, band, show = BOUNTY.echo.showSeconds) {
  const round = [0.5, 0.9, 1.4][band] ?? 1.4, gap = Math.min(0.16, round / (beats + 1)), strokes = [];
  for (let start = 0.7; start + gap * (beats - 1) < show - 0.2; start += round + gap * (beats - 1))
    for (let beat = 0; beat < beats; beat++) strokes.push(+(start + beat * gap).toFixed(3));
  return strokes;
}

/** How near a squad's way out sounds from `distance` metres: { every: seconds between ticks, near: 0..1 }. */
export function beaconPace(distance, tune = BOUNTY.beacon) {
  const [far, slow] = tune.far, [close, fast] = tune.near;
  const near = Math.max(0, Math.min(1, (far - distance) / (far - close)));
  return { every: mix(slow, fast, Math.sqrt(near) * 0.35 + near * 0.65), near };
}

/** Where the way out is from here: from the hall it is up a rope first. { x, z, distance } */
export function wayOut(from, exit) {
  if (from.y > HALL_BELOW) return { x: exit.x, z: exit.z, distance: flat(from, exit) };
  let best = null;
  for (const rope of ROPES) {
    const foot = { x: rope.foot[0], z: rope.foot[2] }, top = { x: rope.top[0], z: rope.top[2] };
    const distance = flat(from, foot) + flat(top, exit);
    if (!best || distance < best.distance) best = { ...foot, distance };
  }
  return best;
}

export function createHuntSigns(context, props) {
  let match = null, later = [], tick = 0, lamps = 0, shrieks = 0, lastShriek = -9;
  const play = (name, options) => context.audio?.play?.(name, options);
  const colourOf = (title) => titleDef(title)?.colour ?? BONE;
  const voiceOf = (title) => {
    const index = BOUNTY.elites.titles.findIndex((entry) => entry.id === title);
    return index < 0 ? GATE_VOICE : index;
  };
  const after = (seconds, run) => later.push({ left: seconds, run });
  const ears = () => context.camera?.position || context.player.pos;
  const above = (pos, y = 1.2) => ({ x: pos.x, y: pos.y + y, z: pos.z });

  function reset() {
    match = null;
    later = [];
    tick = lamps = shrieks = 0;
    lastShriek = -9;
  }

  context.events.on("enemy:wake", ({ enemy, pos }) => {
    if (!match) return;
    const now = match.rules.state.time, [pitch, takes] = SHRIEK[enemy.archetype] || SHRIEK.scav;
    shrieks = now - lastShriek < CHORUS ? shrieks + 1 : 0;
    lastShriek = now;
    play("hunt_wake", { pos: { x: pos.x, y: pos.y, z: pos.z }, variant: takes[shrieks % 3], pitch, jitter: 0.05, gain: shrieks ? 0.75 : 1 });
  });
  context.events.on("enemy:drop", ({ enemy, pos, dead }) => {
    if (match) play("hunt_drop", { pos: above(pos, 0.3), pitch: enemy.archetype === "boss" ? 0.7 : enemy.archetype === "elite" ? 0.84 : 1, gain: dead ? 0.8 : 1 });
  });

  // info: { team: our side, rules, roster, sites } of a hunt; null for a match that has none of this.
  function begin(info) {
    reset();
    match = info;
  }

  // An answer at a post: the slice of light and the strokes that go with it.
  function echo({ post, pos, title, beats, bearing, band }) {
    const strokes = echoBeats(beats || 1, band);
    props.sweep(post, bearing, { colour: colourOf(title), seconds: BOUNTY.echo.showSeconds, beats: strokes });
    for (const at of strokes) after(at, () => play("hunt_tap", { pos: above(pos), variant: voiceOf(title), jitter: 0 }));
  }

  // Everything the rules announce. What is meant for one team stays with that team, also on the
  // page that referees for both.
  function event(type, payload) {
    if (!match || (payload.private && payload.team !== match.team)) return;
    const { pos } = payload, mine = payload.team === match.team;
    if (type === "clock:added") {
      const colour = colourOf(payload.title);
      play("hunt_bell", { jitter: 0 });
      props.answer(payload.post, colour);
      for (let i = 0; i < 3; i++) props.wave(pos, colour, { to: 26, seconds: 1.8, height: 3.4, after: i * 0.28 });
      context.events.emit("hunt:clock", { colour });
      if (payload.count === BOUNTY.gate.needs) after(1.5, () => {
        const gate = nearestGate();
        if (gate) play("hunt_lamp", { pos: above(gate.pos), pitch: 0.62, gain: 1.4, jitter: 0 });
      });
    } else if (type === "echo:sent") after(2.4, () => echo(payload)); // once the bell has died down
    else if (type === "echo:read") echo(payload);
    else if (type === "core:picked" || type === "core:dropped") play("hunt_take", { pos: above(pos, 0.6), pitch: type === "core:picked" ? 1 : 0.72 });
    else if (type === "elite:killed") {
      play("hunt_pulse", { pos: above(pos), variant: voiceOf(payload.title), pitch: 0.7, jitter: 0 });
      props.wave(pos, colourOf(payload.title), { to: 22, seconds: 1.9, height: 4 });
    } else if (type === "permit:gained") play("hunt_facet", { variant: Math.max(0, Math.min(2, Math.ceil(payload.halves / 2) - 1)), gain: payload.halves % 2 ? 0.6 : 1, jitter: 0 });
    else if (type === "permit:unlocked") {
      play("hunt_unlock", { jitter: 0 });
      tick = 2.5; // the first tick of the way out, once that has rung
    } else if (type === "gate:opening") play("cue_alarm", { jitter: 0 });
    else if (type === "gate:open") {
      const gate = nearestGate();
      if (gate) play("hunt_lamp", { pos: above(gate.pos), pitch: 0.5, gain: 1.6 });
    } else if (type === "boss:charging") {
      play("hunt_charge", { pos: above(pos), jitter: 0 });
      props.draw(pos, payload.seconds);
    } else if (type === "boss:shifted") {
      for (const [spot, strength] of [[payload.from, 1], [pos, 0.5]]) props.wave(spot, 0xff2a18, { to: 12, seconds: 0.7, height: 5, strength });
      if (ears().y < HALL_BELOW + 4) play("hunt_dark", { jitter: 0 });
      else play("hunt_dark", { jitter: 0, gain: 0.35, pitch: 0.8 }); // felt through the ground
    } else if (type === "boss:roar" || type === "boss:killed") {
      play("hunt_roar", { pos: above(pos), pitch: type === "boss:killed" ? 0.66 : 1 });
      context.events.emit("hunt:roar", { pos });
    } else if (type === "bounty:picked" || type === "bounty:dropped") play("hunt_take", { pos: above(pos, 0.6), pitch: 0.5, gain: 1.3 });
    else if (type === "extract:started" && mine) play("hunt_facet", { variant: 2, jitter: 0 });
  }

  function nearestGate() {
    const from = ears();
    return (match.sites.gates || []).reduce((best, gate) => (!best || flat(gate.pos, from) < flat(best.pos, from) ? gate : best), null);
  }

  // The tick of our way out, from a point close by in its direction.
  function beacon(dt, view) {
    const exit = view.extraction;
    if (!exit || match.rules.state.over) return;
    const from = ears(), way = wayOut(from, exit.pos), pace = beaconPace(way.distance);
    tick = Math.min(tick, pace.every + 2.5) - dt;
    if (tick > 0) return;
    tick = pace.every;
    const length = Math.max(0.01, flat(way, from)), reach = Math.min(10, length);
    play("hunt_beacon", {
      pos: { x: from.x + ((way.x - from.x) / length) * reach, y: from.y, z: from.z + ((way.z - from.z) / length) * reach },
      pitch: mix(0.72, 1.34, pace.near), gain: mix(0.4, 0.9, pace.near), jitter: 0,
    });
  }

  // heard: false while this player has nobody's ears.
  function update(dt, { heard = true, view = null } = {}) {
    if (!match) return;
    for (let i = later.length - 1; i >= 0; i--) if ((later[i].left -= dt) <= 0) later.splice(i, 1)[0].run();
    const { gate } = match.rules.state;
    if (gate.state === "opening") {
      const step = 1 + Math.floor((1 - gate.left / BOUNTY.gate.openSeconds) * 4);
      if (step > lamps && step <= 4) {
        lamps = step;
        const near = nearestGate();
        if (near) play("hunt_lamp", { pos: above(near.pos), pitch: 0.9 + 0.12 * step });
      }
    }
    if (heard) beacon(dt, view || match.rules.view(match.team));
  }

  return { begin, event, update, reset };
}
