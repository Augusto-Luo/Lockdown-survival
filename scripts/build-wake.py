"""Builds the shriek of the garrison coming awake (hunt_wake) from tyres and belts.

  Blender -b --python scripts/build-wake.py -- <sources dir> [preview dir]

Reads the recordings listed in SOURCES from <sources dir> (not in the repository: the address of
each is beside it) and writes public/audio/wake.ogg with its cut table src/audio/wake-cuts.js.
The four takes are those of `shriek` in src/audio/hunt-sounds.js, which stands in until the file is
there: one syllable, a bark with the long one hard on its heels, and both again higher.

A take is a machine torn loose. On top a locked wheel: skids off a road and a car park, levelled,
then played along one line of pitch, up in under a quarter of a second and a long way down. Beside it
a worn belt, behind both the voice the first version had. Under it all an industrial conveyor played
at half speed and a growl, driven on their own so that the weight does not turn to mud. Everything
lets go and catches together, quick at first and slower as it is dragged to a stop.

The two high takes jam at the top like a tape: the same quarter of a second three times over, on a beat
of 240 a minute, and on the fourth it runs on.
"""
import importlib.util
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("gunfire", os.path.join(HERE, "build-gunfire.py"))
gunfire = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gunfire)
kit = gunfire.kit
SR, ROOT, FS = kit.SR, kit.ROOT, kit.FS
biquad, filtered, fades, db, thump = kit.biquad, kit.filtered, kit.fades, kit.db, kit.thump
TAU = 2 * np.pi

# file -> page. Every page states CC0. The files are the site's public high-quality previews.
SOURCES = {
    "fs/850041.ogg": FS + "850041/",  # tire-squeal, JeffPearson
    "fs/614627.ogg": FS + "614627/",  # screeching tyres / tires, johnnydekk
    "fs/76804.ogg": FS + "76804/",    # AE0090 Volvo 740 GLE handbrake turn 01, audible-edge
    "fs/71739.ogg": FS + "71739/",    # Chrysler LHS tire squeal 04, audible-edge
    "fs/71740.ogg": FS + "71740/",    # Nissan Maxima burnout, audible-edge
    "fs/723215.ogg": FS + "723215/",  # METLFric Friction Between Two Metal Surfaces, KVV_Audio
    "fs/587874.ogg": FS + "587874/",  # Rubber Friction, unfa
    "fs/519027.ogg": FS + "519027/",  # Industrial Conveyor Belt, Kinoton
}
LONG, SKIDS, HANDBRAKE, SQUEAL, BURNOUT, METAL, RUBBER, BELT = SOURCES

CLIMB = .2  # seconds from the start of the long one to its top
BEAT = 60 / 240  # seconds
# bark: (seconds, seconds before the long one) or None. top: the long one's note at its highest, Hz.
# jam: how many beats it is stuck at the top. skid, second: a wheel each, (recording, from, to, the note it sings there); belt: where the worn one is.
TAKES = [
    dict(bark=None, length=1.95, top=1120, skid=(LONG, .72, 3.05, 822), second=(BURNOUT, 3.14, 5.6, 1580), belt=4.0),
    dict(bark=(.1, .13), length=1.9, top=1210, skid=(SKIDS, 27.2, 28.93, 990), second=(HANDBRAKE, 7.52, 9.35, 975), belt=11.2),
    dict(bark=None, length=1.4, jam=3, top=1370, skid=(SKIDS, 3.66, 6.0, 1375), second=(SQUEAL, 2.62, 5.4, 1075), belt=17.5),
    dict(bark=(.085, .11), length=1.35, jam=3, top=1480, skid=(SKIDS, 38.86, 40.12, 1270), second=(HANDBRAKE, 7.52, 9.35, 975), belt=20.2),
]


def level(x, ms):
    """How loud `x` is around each sample."""
    n = min(int(ms * SR / 1000), (len(x) - 1) // 2)
    window = np.hanning(2 * n + 1)
    return np.sqrt(np.maximum(0, np.convolve(x ** 2, window / window.sum(), "same")) + 1e-9)


def play(name, start, end, rate, hp=0, lp=0, note=0, flat=45):
    """A recording read from `start` at `rate` (one value per sample) and back from `end`, its own ups and
    downs taken out. `note`: what it sings, in Hz, brought out of the road noise around it."""
    first, last = int(start * SR), int(end * SR)
    part = kit.sources[name][first:last]
    voice = [biquad("peak", note, 2.2, 13), biquad("peak", 2 * note, 2.5, 7)] if note else []
    part = filtered(part - part.mean(), [biquad("hp", max(hp, 40))] * 2 + voice + ([biquad("lp", lp)] if lp else []))
    at = np.concatenate([[0], np.cumsum(rate)[:-1]]) % (2 * len(part) - 4)
    x = np.interp(np.minimum(at, 2 * len(part) - 4 - at), np.arange(len(part)), part)
    if flat:
        have = level(x, flat)
        x = x / np.maximum(have, have.max() * .03)
    return x / np.sqrt((x ** 2).mean())


def torn(x, share, rng):
    """The converter drops samples, in patches: `share` of them are the one before, held."""
    i, n = 0, len(x)
    out = x.copy()
    while i < n:
        if rng.random() < share[i]:
            hold = 2 + int(rng.random() * 6)
            out[i:i + hold] = x[i]
            i += hold
        else:
            i += 1
    return out


def wander(n, rng, f):
    """A slow drift, about -1..1."""
    x = filtered(rng.standard_normal(n), [biquad("lp", f)] * 2)
    return x / (np.abs(x).max() + 1e-9)


def jammed(x, start, beats, gap):
    """`x` stuck for `beats`: what follows `start` played again and again, each time braked and cut off
    hard, with `gap` of it left until the next; then all of it, from there."""
    a, n = int(start * SR), int(BEAT * SR)
    t = np.arange(n) / SR
    stop = BEAT * .62
    # the reel is held: over its last few hundredths the piece sinks, and is gone
    rate = 1 - .65 * np.clip((t - stop + .05) / .05, 0, 1) ** 1.5
    piece = np.interp(a + np.cumsum(rate) - 1, np.arange(len(x)), x)
    piece *= np.interp(t, [0, .0015, stop - .0015, stop, BEAT - .0015, BEAT], [gap, 1, 1, gap, gap, gap])
    return np.concatenate([x[:a]] + [piece] * beats + [x[a:]])


def syllable(take, length, long, rng):
    n = int(length * SR)
    t = np.arange(n) / SR
    climb = CLIMB if long else length
    drag = np.clip((t - climb) / (length - climb), 0, 1) if long else np.zeros(n)
    up = np.clip(t / climb, 0, 1)
    # the line of pitch: up at once, then a wheel dragged to a stop
    line = (.46 + .54 * up ** .75) * (1 - .4 * drag ** 1.25) if long else .52 + .2 * up
    grab = np.cumsum(47 - 33 * drag ** .8) / SR % 1  # lets go, catches
    line = line * (1 + .035 * wander(n, rng, 9) + (.02 + .05 * drag) * (.5 - grab))
    top = take["top"]

    wheel, second = (play(name, start, end, top * more * line / note, hp=note * .45, note=note)
                     for (name, start, end, note), more in [(take["skid"], 1), (take["second"], .5 if long else 1)])
    # what is left of the first version: a voice, and a second one in and out of step below it
    f = 1.004 * top * line
    slips = np.repeat(rng.choice([.5, .25, 1 / 3, .667], n // 3000 + 1), 3000)[:n]
    under, phase = TAU * np.cumsum(f * slips) / SR, TAU * np.cumsum(f) / SR
    voice = np.sin(phase + 1.1 * np.sin(under)) + .5 * np.sin(2 * phase + .9 * np.sin(under)) + .6 * np.sin(under)
    belt = play(METAL, take["belt"], take["belt"] + 2, .6 * line, hp=500, flat=25)
    groan = play(RUBBER, 115.2, 116.1, .4 * line, hp=280, lp=2600)

    # the short part is over in a fifth of a second, the long part takes all the rest
    shape = db(np.interp(t, [0, .04, climb, climb + .25, length * .55, length * .8, length],
                         [-5, -2, 0, -1, -6, -14, -36])) if long else (1 - .35 * up)
    judder = 1 - (.25 + .5 * drag) * grab ** .8
    edge = np.minimum(1, np.minimum(t / .0025, (length - t) / .025))

    # The wheels and the voice are folded over and driven flat, leaning to one side so that it growls.
    x = wheel + .5 * second + .55 * voice / voice.std()
    x = x / level(x, 60).max() * judder
    x = np.sin((1.5 + .75 * shape) * x + .4)
    x = torn(x, .04 + .1 * drag, rng)
    x = filtered(x, [biquad("hp", 230), biquad("peak", top * .5, .9, 3), biquad("peak", top * 1.9, .9, 5)])
    x = np.tanh(5 * x / level(x, 60).max() + .5)
    # What wears away beside them is driven on its own, and only fills the gaps.
    grit = np.tanh(3.5 * (belt + .8 * groan) / 1.8)
    x = filtered(x / x.std() + .42 * grit / grit.std(), [biquad("hp", 190), biquad("lp", 7000), biquad("lp", 9000), biquad("peak", 2600, .7, 5.5)])
    x = x / x.std() * shape * judder ** .6 * edge

    start = 13.4 + 6 * rng.random()
    low = play(BELT, start, start + 2, np.full(n, .55), hp=70, lp=520)
    f = (66 - 22 * drag) * (1 + .06 * wander(n, rng, 14))
    growl = np.sin(TAU * np.cumsum(f) / SR + 1.2 * np.sin(TAU * np.cumsum(f * 1.503) / SR))
    low = np.tanh(2.4 * (low * .75 + growl) * judder)
    low = filtered(low, [biquad("lp", 330), biquad("lp", 420), biquad("peak", 110, .8, 3)])
    low = low / low.std() * shape ** .7 * edge
    return x, low


def render(take, seed):
    rng = np.random.default_rng(seed)
    bark = take["bark"]
    begin = bark[1] if bark else 0
    jam = take.get("jam", 0)
    out = np.zeros(int((begin + take["length"] + jam * BEAT + .3) * SR))
    parts = ([(0, bark[0], False)] if bark else []) + [(begin, take["length"], True)]
    for at, length, long in parts:
        x, low = syllable(take, length, long, rng)
        if long and jam:
            x, low = jammed(x, CLIMB * .6, jam, 0), jammed(low, CLIMB * .6, jam, .3)
        a = int(at * SR)
        out[a:a + len(x)] += (x + .46 * low) * (1 if long else .85)
        # it comes back off whatever is around, without its edge
        back = filtered(x, [biquad("lp", 2300)]) + .3 * low
        for late, much in [(.083, .2), (.161, .13), (.27, .08)]:
            b = a + int(late * SR)
            part = back[:len(out) - b]
            out[b:b + len(part)] += part * much * (.5 if jam else 1)
    out /= level(out, 60).max()
    # the start of it hits like something giving way: a floor plate, and what it was bolted to
    t = np.arange(int(.5 * SR)) / SR
    plate = sum(g * np.sin(TAU * f * t + p) * np.exp(-t / d) for f, g, d, p in
                [(83, 1, .16, 0), (131, .7, .12, 1), (217, .5, .08, 2), (349, .3, .05, 0), (587, .2, .03, 1)])
    crack = filtered(rng.standard_normal(len(t)), [biquad("hp", 650), biquad("lp", 4800)]) * np.exp(-t / .013)
    for x, much in [(thump(74, .15, 0, drop=.5)[1][:len(t)], 1.5), (plate, .55), (crack / np.abs(crack).max(), .9)]:
        out[:len(x)] += x * much
    out = filtered(np.tanh(1.5 * out), [biquad("hp", 34)])
    return gunfire.dense(fades(out, .0004, .2), 5.2) * .95


def main():
    import aud
    folder, *rest = sys.argv[sys.argv.index("--") + 1:]
    missing = [f"{name}  {page}" for name, page in SOURCES.items() if not os.path.exists(os.path.join(folder, name))]
    if missing:
        sys.exit("missing recordings:\n" + "\n".join(missing))
    for name in SOURCES:
        kit.sources[name] = kit.load(name, folder)
    gap = np.zeros(int(.03 * SR))
    pieces, table, offset = [gap], [], len(gap)
    for n, take in enumerate(TAKES):
        clip = render(take, 11 + n)
        table.append([round(offset / SR, 4), round(len(clip) / SR, 4)])
        pieces += [clip, gap]
        offset += len(clip) + len(gap)
        if rest:
            aud.Sound.buffer(clip.astype(np.float32).reshape(-1, 1), SR).write(
                os.path.join(rest[0], f"{n}.wav"), SR, 1, aud.FORMAT_S16, aud.CONTAINER_WAV, aud.CODEC_PCM)
    sprite = np.concatenate(pieces).astype(np.float32)
    ogg = os.path.join(ROOT, "public/audio/wake.ogg")
    aud.Sound.buffer(sprite.reshape(-1, 1), SR).write(ogg, SR, 1, aud.FORMAT_FLOAT32, aud.CONTAINER_OGG, aud.CODEC_VORBIS, 128000, 4096)
    with open(os.path.join(ROOT, "src/audio/wake-cuts.js"), "w") as file:
        file.write("// Generated by scripts/build-wake.py. Do not edit by hand.\n"
                   "// The takes of hunt_wake in public/audio/wake.ogg: [offset, seconds].\n"
                   f"export const WAKE_SECONDS = {len(sprite) / SR:.4f};\n"
                   f"export const WAKE_CUTS = {json.dumps(table)};\n")
    print(f"{ogg}: {len(sprite) / SR:.1f} s, {os.path.getsize(ogg) / 1024:.0f} KB, {len(TAKES)} takes")


if __name__ == "__main__":
    main()
