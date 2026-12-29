// What the hands do to each gun, and when: names of handling sounds on the beats of the reload the
// viewmodel plays. Data and arithmetic only. weapon.js asks which cues its clock has just passed
// and emits them as "weapon:handling"; src/audio/handling-clips.js has the sounds.
//
// A cue is [name, beat, seconds after it, "empty" | "partial" when only that reload has it].
// Beats (reloadCues): "begin", "out" (the magazine leaves the well; the breech is open), "belt" (the
// hand is at the pouch), "in" (seated), "bolt" (the handle is home), "end" (the reload is over).
const MAG = [
  ["start", "begin", 0.03],
  ["grip", "out", -0.06],
  ["release", "out", 0],
  ["stow", "belt", 0],
  ["fresh", "leave", 0],
  ["knock", "in", -0.07],
  ["seat", "in", 0],
  ["end", "end", -0.24],
];
const RACK = [["rack", "bolt", -0.13, "empty"], ["home", "bolt", 0, "empty"]];

const RELOADS = {
  // the palm comes back and drives it home
  m77: [...MAG, ["tap", "in", 0.13], ...RACK],
  twin_tap: [...MAG, ["tap", "in", 0.14], ...RACK],
  // the long thin magazine takes a second tap to stay in
  bully: [...MAG, ["tap", "in", 0.1], ...RACK],
  // the heavy one is tugged to see that it holds
  b33: [...MAG, ["tap", "in", 0.15], ...RACK],
  // no visible magazine: it slides out of the grip and in again, then the slide drops
  magnum: [...MAG.filter(([name]) => name !== "grip"), ["home", "bolt", 0, "empty"]],
  longshot: [
    ...MAG,
    // here the bolt flies home in 0.03 s, too short for the push of the cycle after a shot
    ["lift", "bolt", -0.19, "empty"], ["pull", "bolt", -0.15, "empty"], ["lock", "bolt", 0, "empty"],
  ],
  // a cell behind two clamps; once they are shut the coil wakes
  zeus: [
    ...MAG.filter(([name]) => name !== "grip"), ["unclamp", "out", -0.14],
    ["clamp", "in", 0.14], ["spin", "in", 0.24], ...RACK,
  ],
  // The shells themselves are added per barrel below.
  wstr: [["start", "begin", 0.03], ["latch", "out", -0.18], ["open", "out", -0.02], ["snap", "bolt", -0.01], ["end", "bolt", 0.1]],
  // The Hounds' own action events (hound-action.js) carry the open, eject, insert and close;
  // these are the hands in between, on the same clock.
  lever: [["start", "begin", 0.02]],
  revolver: [
    ["start", "begin", 0.02], ["grip", "begin", 0.44], ["stow", "begin", 1.08],
    ["drop", "begin", 1.3], ["knock", "begin", 1.79], ["end", "begin", 2.7],
  ],
};

// Working the bolt after a shot: seconds since it. An empty gun keeps the bolt back.
const BOLT_CYCLE = [["lift", 0.04], ["pull", 0.1], ["push", 0.34], ["lock", 0.58]].map(([cue, t]) => ({ cue, t }));

const byTime = (a, b) => a.t - b.t;

// The cues of one reload, in order: [{ t, cue }], seconds on the reload's own clock.
// timeline: { magout, magin, boltT }, the seconds reloadKeys() gave the hand; T: how long it takes.
export function reloadCues(id, { T, empty = false, shells = 1 }, { magout = 0, magin = 0, boltT = 0 } = {}) {
  const middle = (magout + magin) / 2;
  const beats = {
    begin: 0, out: magout, in: magin, bolt: boltT, end: T,
    // The hand reaches the pouch 0.34 s after the pull and leaves it 0.3 s before the seat; a
    // quickened reload has no room for both and turns round half way.
    belt: Math.min(magout + 0.32, middle - 0.02), leave: Math.max(magin - 0.32, middle),
  };
  const cues = [];
  for (const [cue, beat, after, only] of RELOADS[id] || []) {
    if (only && (only === "empty") !== !!empty) continue;
    cues.push({ cue, t: Math.max(0.01, beats[beat] + after) });
  }
  if (id === "wstr") {
    const trips = Math.max(1, Math.min(2, shells)), span = (magin - magout) / trips;
    for (let i = 0; i < trips; i++) {
      cues.push({ cue: "stow", t: magout + span * (i + 0.36) });
      // the hull rubs down the chamber for 0.06 s, then its rim is home
      cues.push({ cue: "shell", t: magout + span * (i + 1) - 0.06 });
    }
  } else if (id === "lever") {
    // one round at a time: up from the belt and against the gate, 0.43 s apart
    for (let i = 0; i < shells; i++) cues.push({ cue: "round", t: 0.54 + 0.43 * i });
  }
  return cues.filter(({ t }) => t < T).sort(byTime);
}

export function boltCues(ammo) {
  return ammo > 0 ? BOLT_CYCLE : BOLT_CYCLE.slice(0, 2);
}

// The cues a clock passes when it moves from `from` to `to`: each exactly once, whatever the frame rate.
export function crossedCues(cues, from, to) {
  return cues.filter(({ t }) => t > from && t <= to).map(({ cue }) => cue);
}
