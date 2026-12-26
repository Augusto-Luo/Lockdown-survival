// The interface's recorded cues: one stereo file (public/audio/interface.ogg, from "Marathon Skin
// for DeepSeek Harness", MIT, licenses/marathon-skin-MIT.txt), decoded once and cut by the clock.
// The cuts are that project's own (its src/sound.js): [offset, seconds, variants], fifty
// milliseconds of silence between them. Which cue an action gets is src/ui/ui-cues.js's business.
export const INTERFACE_CUTS = {
  tick: [0, 0.1, 1],
  blip: [0.15, 0.15, 3],
  open: [0.75, 0.4, 1],
  back: [1.2, 0.25, 1],
  switch: [1.5, 0.8, 1], // its loudest moment is 0.395 s in: the mode switch stamps there
  send: [2.95, 0.45, 1],
  pick: [4.15, 0.3, 1],
  release: [6.8, 0.75, 1],
};

// cue -> which cut, how loud, and the synthesised cue that stands in while the file is not there
export const INTERFACE_CUES = {
  hover: { cut: "tick", gain: 0.34, stand: "ui_hover" },
  click: { cut: "blip", gain: 0.85, stand: "ui_click" },
  pick: { cut: "pick", gain: 0.8, stand: "ui_click" },
  close: { cut: "back", gain: 0.9, stand: "ui_click" },
  open: { cut: "open", gain: 0.9, stand: "ui_click" },
  ready: { cut: "send", gain: 0.95, stand: "ui_click" },
  unready: { cut: "release", gain: 0.7, stand: "ui_click" },
  mode: { cut: "switch", gain: 1.5, stand: "ui_click" },
};

// audio: the AudioContext. out: the node the cues go to (the game's dry bus, so the master volume
// applies). load() -> Promise<ArrayBuffer>.
export function createInterfaceClips(audio, out, { load, random = Math.random }) {
  let buffer = null;
  const ready = Promise.resolve()
    .then(load)
    .then((data) => audio.decodeAudioData(data))
    .then((decoded) => { buffer = decoded; })
    .catch((error) => console.warn("[audio] interface cues unavailable, using the synthesised ones", error));
  return {
    ready,
    // false: nothing was started, and the caller may play the stand-in
    play(cue) {
      const def = INTERFACE_CUES[cue];
      if (!def || !buffer) return false;
      const [offset, seconds, variants] = INTERFACE_CUTS[def.cut];
      const cut = Math.min(variants - 1, Math.floor(random() * variants));
      const source = audio.createBufferSource(), gain = audio.createGain();
      source.buffer = buffer;
      gain.gain.value = def.gain;
      source.connect(gain);
      gain.connect(out);
      source.onended = () => gain.disconnect();
      source.start(audio.currentTime, offset + cut * (seconds + 0.05), seconds);
      return true;
    },
  };
}
