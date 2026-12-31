// What a hunt tells the player, told in light and sound: nothing here has a word in it, on screen or
// anywhere. The rules announce, this decides who in the match may see or hear it, and plays it.
//   a Mini-Boss    nothing, until somebody finds it; its voice, its beats and its colour as it falls
//   an echo post   a glint now and then; woken, it puts up a hologram anybody there can see, in the
//                  voice and the beats of whoever it shows (echo-posts.js)
//   more time      a bell for the whole map, and waves of light from where a Mini-Boss, or the Boss, fell
//   a time core    given to the bunker, a lamp in its colour at every gate, with a clack
//   what hangs     a shriek as it comes awake (src/enemies/hanging.js), and the thud of it landing
//   our way out    three notes as we come to know of it, and a point on our own maps
//   a beacon       a horn from where it stands, whoever's it is, quicker towards the end; then the
//                  light that takes a squad away (src/effects/ascent.js)
// Everything timed runs on the match's own clock, so every page of a networked match agrees.
import { BOUNTY, titleDef } from "../match/bounty-config.js";
import { liftCentre } from "../effects/ascent.js";

const BONE = 0xfff1c2, LIME = 0xb4ff33, RED = 0xff3b2f;
const GATE_VOICE = 3; // hunt_tap's take for what is nobody's; 0..2 are the Mini-Bosses
const BELOW = -5; // metres: under this the Boss is heard through the hall, not the ground
const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

// How deep each grade shrieks, and which takes it uses, first, second and third in a chorus
// (hunt_wake: 0 long, 1 bark + long, 2 and 3 the same, higher, and jamming at the top). What is deep never
// jams: slowed down that far it would only limp.
const SHRIEK = { boss: [0.6, [0, 1, 0]], elite: [0.76, [1, 0, 1]], guard: [0.92, [0, 3, 2]], heavy: [0.8, [0, 1, 0]], raider: [1, [2, 1, 0]], scav: [1.08, [3, 2, 1]] };
const CHORUS = 1.4; // seconds: whoever joins in within this of the last one stays under it

/** Seconds between two blasts of a beacon's horn with `left` seconds to go. */
export const hornPace = (left) => (left > 10 ? 2.5 : left > 3.5 ? 1.25 : 0.62);

/** When the voice of whoever a post shows is heard: its `beats` strokes, twice. Seconds. */
export const showBeats = (beats) => [0.55, 2.6].flatMap((start) => Array.from({ length: beats }, (_, beat) => +(start + beat * 0.17).toFixed(2)));

export function createHuntSigns(context, props) {
  let match = null, later = [], horns = new Map(), lamps = 0, shrieks = 0, lastShriek = -9;
  const play = (name, options) => context.audio?.play?.(name, options);
  const colourOf = (title) => titleDef(title)?.colour ?? BONE;
  const voiceOf = (title) => {
    const index = BOUNTY.elites.titles.findIndex((entry) => entry.id === title);
    return index < 0 ? GATE_VOICE : index;
  };
  const flash = (pos, colour, y, intensity, reach, seconds) => context.render?.lightPool?.flash?.(above(pos, y), colour, intensity, reach, seconds);
  const after = (seconds, run) => later.push({ left: seconds, run });
  const ears = () => context.camera?.position || context.player.pos;
  const above = (pos, y = 1.2) => ({ x: pos.x, y: pos.y + y, z: pos.z });

  function reset() {
    match = null;
    later = [];
    horns = new Map();
    lamps = shrieks = 0;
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

  // A post wakes, in the colour of the core that did it, and puts up what it has to show. Whoever stands
  // there sees and hears it, whoever woke it.
  function show({ post, pos, title, target }) {
    props.wake(post, colourOf(title));
    props.show(post, target);
    if (!target) return;
    for (const at of showBeats(titleDef(target.title)?.beats || 1)) after(at, () => play("hunt_tap", { pos: above(pos), variant: voiceOf(target.title), jitter: 0 }));
  }

  // Everything the rules announce. What is meant for one team stays with that team, also on the
  // page that referees for both.
  function event(type, payload) {
    if (!match || (payload.private && payload.team !== match.team)) return;
    const { pos } = payload, mine = payload.team === match.team;
    if (type === "clock:added") {
      const colour = colourOf(payload.title);
      play("hunt_bell", { jitter: 0 });
      for (let i = 0; i < 3; i++) props.wave(pos, colour, { to: 26, seconds: 1.8, height: 3.4, after: i * 0.28 });
      context.events.emit("hunt:clock", { colour });
    } else if (type === "echo:woken") show(payload);
    else if (type === "core:picked" || type === "core:dropped") play("hunt_take", { pos: above(pos, 0.6), pitch: type === "core:picked" ? 1 : 0.72 });
    else if (type === "core:given") {
      // Every gate takes it at once: each hunter hears the one nearest to them.
      const gate = nearestGate(), colour = colourOf(payload.title);
      if (gate) play("hunt_lamp", { pos: above(gate.pos), pitch: 0.5 + 0.12 * payload.count, gain: 1.4, jitter: 0 });
      play("hunt_tap", { pos: above(pos), variant: voiceOf(payload.title), jitter: 0 });
      props.wave(pos, colour, { to: 9, seconds: 0.9 });
      flash(pos, colour, 1.2, 24, 12, 0.35);
    } else if (type === "elite:killed") {
      play("hunt_pulse", { pos: above(pos), variant: voiceOf(payload.title), pitch: 0.7, jitter: 0 }); // (its waves: clock:added)
    } else if (type === "leave:earned") [0, 1, 2].forEach((variant) => after(0.5 + variant * 0.24, () => play("hunt_facet", { variant, jitter: 0 })));
    else if (type === "beacon:started") {
      if (mine) play("hunt_facet", { variant: 2, jitter: 0 });
      props.wave(pos, mine ? LIME : RED, { to: BOUNTY.extraction.radius * 2, seconds: 1.2, height: 4 });
    } else if (type === "beacon:closed") {
      const colour = mine ? LIME : RED, { radius, lift } = BOUNTY.extraction;
      if (!payload.who.length) return void play("hunt_take", { pos: above(pos), pitch: 0.4, gain: 1.6 });
      props.ascend(pos, colour);
      play("hunt_ascend", { pos: above(pos, 3), pitch: mine ? 1 : 0.9, jitter: 0 });
      if (mine) after(lift.seconds - 0.5, () => play("hunt_unlock", { jitter: 0 }));
      for (let i = 0; i < 2; i++) props.wave(pos, colour, { from: radius * 2.2, to: 0.3, seconds: lift.pull, height: 2.5, after: i * 0.25, strength: 0.8 });
      flash(pos, colour, 2, 60, 26, 0.5);
      after(lift.seconds, () => {
        flash(pos, colour, 5, 90, 34, 0.35);
        props.wave(pos, colour, { to: 30, seconds: 1.3, height: 3 });
      });
    } else if (type === "hunter:left") {
      // Somebody who goes along from somewhere else has a light of their own.
      const at = match.roster.get(payload.id)?.body?.pos;
      if (at && liftCentre(at, pos, BOUNTY.extraction.radius) !== pos) props.ascend(at, mine ? LIME : RED, 1.5);
    } else if (type === "gate:opening") play("cue_alarm", { jitter: 0 });
    else if (type === "gate:open") {
      const gate = nearestGate();
      if (gate) play("hunt_lamp", { pos: above(gate.pos), pitch: 0.5, gain: 1.6 });
    } else if (type === "boss:charging") {
      play("hunt_charge", { pos: above(pos), jitter: 0 });
      props.draw(pos, payload.seconds);
    } else if (type === "boss:shifted") {
      for (const [spot, strength] of [[payload.from, 1], [pos, 0.5]]) props.wave(spot, 0xff2a18, { to: 12, seconds: 0.7, height: 5, strength });
      if (ears().y < BELOW) play("hunt_dark", { jitter: 0 });
      else play("hunt_dark", { jitter: 0, gain: 0.35, pitch: 0.8 }); // felt through the ground
    } else if (type === "boss:roar" || type === "boss:killed") {
      play("hunt_roar", { pos: above(pos), pitch: type === "boss:killed" ? 0.66 : 1 });
      context.events.emit("hunt:roar", { pos });
    } else if (type === "bounty:picked" || type === "bounty:dropped") play("hunt_take", { pos: above(pos, 0.6), pitch: 0.5, gain: 1.3 });
  }

  function nearestGate() {
    const from = ears();
    return (match.sites.gates || []).reduce((best, gate) => (!best || flat(gate.pos, from) < flat(best.pos, from) ? gate : best), null);
  }

  // The horn of every beacon that runs, from where it stands: it says "here" to both squads.
  function sound(dt) {
    const { beacons } = match.rules.state;
    for (const team of horns.keys()) if (!beacons.has(team)) horns.delete(team);
    for (const [team, { pos, left }] of beacons) {
      const wait = (horns.get(team) ?? 0.4) - dt;
      if (wait <= 0) play("hunt_alarm", { pos: above(pos, 3), pitch: team === match.team ? 1 : 0.84, gain: left > 10 ? 1 : 1.2, jitter: 0 });
      horns.set(team, wait <= 0 ? hornPace(left) : Math.min(wait, hornPace(left)));
    }
  }

  function update(dt) {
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
    if (!match.rules.state.over) sound(dt);
  }

  return { begin, event, update, reset };
}
