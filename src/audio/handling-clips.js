// The sounds of the player's hands on the gun: one mono file (public/audio/handling.ogg, cut and
// layered from public-domain recordings by scripts/build-handling-sounds.py, see
// THIRD_PARTY_NOTICES.md), decoded once and cut by the clock. The cut table is written by the same
// script; src/weapons/handling-cues.js decides when each cue is due.
import { HANDLING_CUTS, HANDLING_SECONDS } from "./handling-cuts.js";

// What stands in while the file is not there: cue -> [synthesised cue, how to play it]. The other
// cues are then silent, and the Hounds keep their own recorded action either way.
const magout = ["reload_magout"], magin = ["reload_magin"], bolt = ["reload_bolt"];
export const HANDLING_STANDS = {
  start: ["jump", { gain: 0.5, pitch: 1.3 }],
  release: magout, open: magout,
  seat: magin, shell: magin,
  home: bolt, lock: bolt, snap: bolt,
  dry: ["rifle_dry", { gain: 0.9 }],
};

const VOICES = 8;
const IN = 0.0015, OUT = 0.006; // ramps at the cut edges, so that none of them clicks

// audio: the AudioContext. out: the node the cues go to (the game's near bus).
// load() -> Promise<ArrayBuffer>.
export function createHandlingClips(audio, out, { load, random = Math.random }) {
  let buffer = null;
  const live = [], last = new Map();
  const ready = Promise.resolve()
    .then(load)
    .then((data) => audio.decodeAudioData(data))
    .then((decoded) => {
      if (decoded.duration < HANDLING_SECONDS - 0.05) throw new Error("truncated handling sprite");
      buffer = decoded;
    })
    .catch((error) => console.warn("[audio] handling sounds unavailable, using the synthesised ones", error));

  function fade(voice, seconds) {
    const now = audio.currentTime, { gain } = voice.gain;
    // hold the level it has now, then let go
    if (gain.cancelAndHoldAtTime) gain.cancelAndHoldAtTime(now);
    else { gain.cancelScheduledValues(now); gain.setValueAtTime(voice.level, now); }
    gain.linearRampToValueAtTime(0, now + seconds);
    voice.source.stop(now + seconds + 0.01);
  }

  return {
    ready,
    // false: nothing was started, and the caller may play the stand-in
    play(gun, cue) {
      const cuts = HANDLING_CUTS[gun]?.[cue];
      if (!cuts || !buffer) return false;
      // never the same take twice running, and never quite the same pitch or level
      const key = `${gun}.${cue}`, before = last.get(key);
      let take = Math.floor(random() * cuts.length);
      if (take === before && cuts.length > 1) take = (take + 1) % cuts.length;
      last.set(key, take);
      const [offset, seconds] = cuts[take];
      const rate = 1 + (random() - 0.5) * 0.06, level = 1 - random() * 0.14;
      const now = audio.currentTime, length = seconds / rate;
      const source = audio.createBufferSource(), gain = audio.createGain();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(level, now + IN);
      gain.gain.setValueAtTime(level, now + length - OUT);
      gain.gain.linearRampToValueAtTime(0, now + length);
      source.connect(gain);
      gain.connect(out);
      const voice = { source, gain, level };
      live.push(voice);
      source.onended = () => {
        gain.disconnect();
        const at = live.indexOf(voice);
        if (at >= 0) live.splice(at, 1);
      };
      source.start(now, offset, seconds);
      if (live.length > VOICES) fade(live.shift(), 0.02);
      return true;
    },
    // The hands were taken off the gun: what is still ringing is let go.
    cut() {
      for (const voice of live.splice(0)) fade(voice, 0.04);
    },
  };
}
