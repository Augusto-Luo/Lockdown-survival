"""Builds the first-person gunshots of every weapon but the two Hound guns.

  Blender -b --python scripts/build-gunfire.py -- <sources dir> [preview dir]

Reads the recordings listed in SOURCES from <sources dir> (not in the repository: the address of
each is beside it) and writes public/audio/gunfire.ogg with its cut table src/audio/gunfire-cuts.js.

Real rifles do the work: the crack, the blast and the roll of each shot are slices of live fire on a
range, the clatter behind it is the real action of a similar gun. Synthesis only fills in what small
recorders lose, the push below 150 Hz, and the discharge of the rail gun. The sum is then given the
gun's own balance (BALANCE: energy per octave over the first 0.1 s) and its own decay (FALL), and
driven to one ceiling, so that eight guns cut from two rifles stay eight guns.
"""
import importlib.util
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("handling", os.path.join(HERE, "build-handling-sounds.py"))
kit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(kit)
SR, ROOT, FS, BSB = kit.SR, kit.ROOT, kit.FS, kit.BSB
cut, thump, biquad, filtered, fades, db = kit.cut, kit.thump, kit.biquad, kit.filtered, kit.fades, kit.db

# file -> page. Every page states CC0.
SOURCES = {
    "fs/677395.ogg": FS + "677395/",  # Lever Action Winchester, GrayEpic: four rounds on a range
    "fs/76885.ogg": FS + "76885/",    # Marlin.wav, Jon285: seven rounds of .357
    "fs/689395.ogg": FS + "689395/",  # Assault Rifle AR15 Airsoft Foley and Firing, Joblez
    "fs/689396.ogg": FS + "689396/",  # M1911 Pistol .45 Airsoft Pistol Foley, Joblez
    "fs/842989.ogg": FS + "842989/",  # MP5 airsoft, fired empty, Sadiquecat
    "fs/701049.ogg": FS + "701049/",  # Hunting Rifle, Kohnn
    "fs/52202.ogg": FS + "52202/",    # Single Barreled Shotgun Loading, sentryx86
    "bsb/3442.flac": BSB + "electric-strike-1-s3442.html",
}
RANGE, MARLIN, AR, COLT, MP5 = "fs/677395.ogg", "fs/76885.ogg", "fs/689395.ogg", "fs/689396.ogg", "fs/842989.ogg"
# Where each round goes off, filled in from the recordings themselves.
rounds = {}

BANDS = [(30, 80), (80, 160), (160, 320), (320, 640), (640, 1250), (1250, 2500), (2500, 5000), (5000, 10000), (10000, 18000)]
# dB of the whole in each band, over the first tenth of a second.
BALANCE = {
    "m77": [-8, -6, -7.5, -9.5, -9.5, -10, -11, -12, -18],
    "bully": [-12, -5.5, -9, -10, -9, -9, -11, -13, -18],
    "magnum": [-8, -5, -9.5, -12, -10, -10, -10.5, -11, -13],
    "twin_tap": [-11, -5.5, -7.5, -11, -10, -9, -10, -11, -14],
    "b33": [-9, -3.8, -8, -11.5, -12, -11.5, -12, -12, -16],
    "longshot": [-7, -4.6, -10, -12.5, -11.5, -9.5, -9.5, -11, -14],
    "wstr": [-6.5, -5, -7.5, -12, -10.5, -11, -11, -11.5, -16],
    "zeus": [-6, -5, -9, -12, -11, -11, -9.5, -10, -12],
}
# How each dies away: [ms, dB, ...] below its loudest.
FALL = {
    "m77": [0, 0, 10, -1.5, 25, -3, 45, -6, 80, -9, 120, -13, 160, -16, 240, -22, 320, -29, 420, -40, 470, -70],
    "bully": [0, 0, 8, -2.5, 20, -5, 40, -9.5, 60, -14, 90, -19, 140, -27, 200, -38, 240, -70],
    "magnum": [0, 0, 10, -2, 25, -4, 50, -6, 80, -8, 120, -11, 160, -14, 240, -19, 320, -25, 400, -32, 500, -44, 540, -70],
    "twin_tap": [0, 0, 10, -1.5, 25, -3, 45, -5, 80, -7.5, 120, -10, 160, -13, 240, -18, 320, -24, 400, -31, 500, -42, 540, -70],
    "b33": [0, 0, 10, -1.5, 20, -3, 45, -7, 62, -9.5, 100, -12, 160, -16, 240, -21, 320, -27, 450, -38, 520, -70],
    "longshot": [0, 0, 12, -1, 30, -2, 60, -4, 100, -6.5, 160, -9.5, 240, -13.5, 320, -17.5, 450, -23, 650, -31, 850, -42, 980, -70],
    "wstr": [0, 0, 12, -1, 30, -2.5, 60, -5, 100, -8, 160, -12, 240, -16.5, 350, -22, 500, -30, 680, -42, 760, -70],
    "zeus": [0, 0, 10, -1, 30, -1.5, 60, -3, 100, -5.5, 160, -8.5, 240, -12.5, 350, -17, 500, -22.5, 700, -31, 900, -43, 1000, -70],
}
# How dense it is made: dB between the ceiling and the loudest 50 ms. Less is louder.
DENSITY = {"m77": 7.2, "bully": 9.2, "magnum": 7.4, "twin_tap": 7.4, "b33": 7.0, "longshot": 5.8, "wstr": 5.6, "zeus": 6.0}


def shot(source, n, seconds, gain, pitch=1.0, skip=0.0, at=0.0, **more):
    """Round `n` of a range recording, from its first instant (or `skip` seconds into it)."""
    times = rounds[source]
    return cut(source, times[n % len(times)] + skip, seconds, gain, pitch, at, **more)


def crack(n, gain, pitch=1.0, hp=1500):
    return shot(MARLIN, n, .034, gain, pitch, hp=hp, tail=.022, head=.0002)


def blast(n, seconds, gain, pitch=1.0, **more):
    return shot(RANGE, n, seconds, gain, pitch, head=.0002, **more)


def push(n, gain, pitch, lp=460, seconds=.3):
    """The low half of the same round: played slow, it is what a bigger one does."""
    return shot(RANGE, n, seconds * pitch, gain, pitch, lp=lp, head=.0006)


def roll(n, seconds, gain, pitch, lp, at=.045):
    """What comes back over open ground, from later in the same take."""
    return shot(RANGE, n, seconds * pitch, gain, pitch, .1, at, lp=lp, head=.03, tail=seconds * .5)


def arc(f0, f1, seconds, gain, at=0.0, seed=0):
    """A discharge: a falling tone torn up by its own noise."""
    t = np.arange(int(seconds * SR)) / SR
    noise = np.random.default_rng(seed).standard_normal(len(t))
    tear = filtered(noise, [biquad("lp", 420)])
    tear /= np.abs(tear).max()
    f = f1 + (f0 - f1) * np.exp(-t / (seconds * .16))
    x = np.sin(2 * np.pi * np.cumsum(f * (1 + .55 * tear)) / SR)
    x = (np.sign(x) * np.abs(x) ** .5) * np.exp(-t / (seconds * .3)) * (.55 + .45 * np.abs(tear))
    return at, fades(x, .0003, .03) / np.abs(x).max() * db(gain)


def guns():
    """{gun: [variant, ...]}, a variant being a list of layers."""
    bolt = "fs/701049.ogg"
    out = {}
    # A mid-weight rifle: a flat bark, the carrier slamming back and home behind it.
    out["m77"] = [[
        crack(n, -2, .92), blast(n, .34, 0, .86), push(n + 1, 0, .5), thump(96, .036, -1, drop=.55), roll(n, .4, -9, .8, 2600),
        cut(AR, [19.955, 21.09, 22.36, 19.955][n], .07, -10, [1.05, 1.0, 1.08, .97][n], .026, hp=700),
        cut(MP5, [10.86, 22.91][n % 2], .05, -13, 1.1, .066, hp=900),
    ] for n in range(4)]
    # A small round out of thin sheet metal at eighteen a second: all snap, and gone.
    out["bully"] = [[
        crack(n + 1, 0, 1.22, 1100), blast(n, .13, -1, 1.28), push(n, -3, .72, 620, .14), thump(142, .018, -4, drop=.6),
        cut(MP5, [10.86, 22.91][n % 2], .045, -6, [1.25, 1.18, 1.32, 1.22][n], .013, hp=800),
        cut(MP5, [22.91, 10.86][n % 2], .03, -11, 1.4, .036, hp=1500),
    ] for n in range(4)]
    # A heavy pistol: brighter than the rifles, the slide a block of steel.
    out["magnum"] = [[
        crack(n + 2, 1, .84, 1200), blast(n + 1, .36, 0, 1.02), push(n, 0, .56), thump(112, .036, 0, drop=.5), roll(n + 1, .42, -9, .94, 3600),
        cut(COLT, [27.445, 23.395, 27.445][n], .05, -9, [.8, .84, .76][n], .03, hp=900),
        cut(AR, [21.09, 22.36, 19.955][n], .05, -14, .9, .078, hp=700),
    ] for n in range(3)]
    # A battle rifle, two at a time: hard and ringing.
    out["twin_tap"] = [[
        crack(n, 0, .8, 1300), blast(n + 2, .38, 0, .92), push(n, -1, .54), thump(104, .03, -2, drop=.55), roll(n + 2, .44, -8, .84, 3200),
        cut(AR, [22.36, 19.955, 21.09, 22.36][n], .09, -9, [.84, .8, .86, .78][n], .022, hp=500),
    ] for n in range(4)]
    # The volley rifle: thick, slack, more in the chest than in the ear.
    out["b33"] = [[
        crack(n + 3, -4, .72, 1200), blast(n + 1, .36, -1, .74), push(n + 2, 1, .42, 420), thump(84, .04, 1, drop=.6), roll(n, .46, -8, .68, 2000),
        cut(AR, [19.955, 22.36, 21.09][n], .08, -10, [.66, .7, .62][n], .024, hp=350),
    ] for n in range(3)]
    # The long rifle: a crack that hurts, then the ground answers.
    out["longshot"] = [[
        crack(n, 2, .74, 1100), crack(n + 3, -3, .6, 900), blast(n, .6, 0, .72), push(n + 1, 1, .36, 380, .5), thump(74, .07, 1, drop=.5),
        roll(n, .85, -5, .62, 2400), cut(bolt, [10.295, 14.14, 10.295][n], .08, -20, .8, .12, hp=600),
    ] for n in range(3)]
    # A twelve-bore: no crack to speak of, a wall of air.
    out["wstr"] = [[
        crack(n + 1, -3, .62, 900), blast(n + 2, .46, 0, .62), blast(n, .3, -4, .9), push(n, 2, .34, 420, .42), thump(68, .06, 2, drop=.55),
        roll(n + 1, .6, -7, .58, 1900), cut("fs/52202.ogg", [.375, 5.385, 8.265][n], .06, -19, .8, .05, hp=500),
    ] for n in range(3)]
    # The rail gun: the coil lets go before the shot has left it.
    out["zeus"] = [[
        arc(5200, 210, .42, -3, seed=n), arc(9000, 900, .13, -5, .004, seed=n + 7), cut("bsb/3442.flac", [.03, .2, .03][n], .2, -9, [.8, .72, .66][n], .002, hp=900),
        crack(n + 2, 1, .68, 1200), blast(n + 1, .5, -1, .66), push(n + 2, 1, .34, 380, .5), thump(62, .085, 2, drop=.5), roll(n + 2, .85, -6, .55, 2200),
    ] for n in range(3)]
    return out


def balance(x):
    """Energy per band over the first 0.1 s, dB of the whole."""
    n = int(.1 * SR)
    head = np.pad(x[:n], (0, max(0, n - len(x)))) * np.hanning(2 * n)[n:]
    power, f = np.abs(np.fft.rfft(head, 4 * n)) ** 2, np.fft.rfftfreq(4 * n, 1 / SR)
    bands = np.array([power[(f >= low) & (f < high)].sum() for low, high in BANDS])
    return 10 * np.log10(bands / bands.sum() + 1e-9)


def level(x, ms=6):
    n = int(ms * SR / 1000)
    window = np.hanning(2 * n + 1)
    window[:n] *= .25  # look back less than ahead: the attack stays an attack
    return np.sqrt(np.convolve(x ** 2, window / window.sum(), "same") + 1e-12)


def fall(x, points):
    """Gives `x` the decay in `points`, by turning it up and down along the way."""
    t = np.arange(len(x)) / SR * 1000
    want = db(np.interp(t, points[::2], points[1::2]))
    have = level(x)
    have /= have[:int(.012 * SR)].max()
    return x * np.clip(want / have, db(-40), db(20))


def dense(x, crest):
    """Holds down whatever stands out of the shot until its loudest 50 ms are `crest` dB under the ceiling."""
    n = int(.0009 * SR)
    for _ in range(14):
        x = x / np.abs(x).max()
        if kit.window_db(x) >= -crest:
            break
        # the loudest sample near each one, smoothed: the gain never moves faster than the ear follows
        near = np.lib.stride_tricks.sliding_window_view(np.pad(np.abs(x), n), 2 * n + 1).max(1)
        near = np.convolve(np.pad(near, n, "edge"), np.hanning(2 * n + 1) / n, "valid")
        x = x * np.minimum(1, .62 / np.maximum(near, 1e-9)) ** .6
        x = np.tanh(x * 1.25)
    return x / np.abs(x).max()


def render(gun, layers):
    out = np.zeros(int(FALL[gun][-2] / 1000 * SR))
    for at, x in layers:
        start = int(at * SR)
        x = x[:len(out) - start]
        out[start:start + len(x)] += x
    out = filtered(out, [biquad("hp", 36)])
    for _ in range(7):
        off = np.clip(np.array(BALANCE[gun]) - balance(out), -7, 7)
        out = filtered(out, [biquad("peak", np.sqrt(low * high), 1.1, gain * .7) for (low, high), gain in zip(BANDS, off)])
        out = fall(out, FALL[gun])
    # Air and distance take the top off the end of it.
    dark = filtered(out, [biquad("lp", 1700)])
    mix = np.clip((np.arange(len(out)) / SR - .05) / .3, 0, .8)
    out = out * (1 - mix) + dark * mix
    out = np.concatenate([np.zeros(int(.0003 * SR)), out])
    return dense(fades(out, .0003, .02), DENSITY[gun]) * .97


def main():
    import aud
    folder, *rest = sys.argv[sys.argv.index("--") + 1:]
    missing = [f"{name}  {page}" for name, page in SOURCES.items() if not os.path.exists(os.path.join(folder, name))]
    if missing:
        sys.exit("missing recordings:\n" + "\n".join(missing))
    for name in SOURCES:
        kit.sources[name] = kit.load(name, folder)
    # A round goes off where the recording first leaps, a little before its loudest.
    for name, rough in {RANGE: [.56, 2.465, 4.125, 5.725], MARLIN: [1.765, 3.225, 5.195, 7.315]}.items():
        rounds[name] = []
        for t in rough:
            a = int((t - .03) * SR)
            part = np.abs(kit.sources[name][a:a + int(.08 * SR)])
            rounds[name].append((a + int(np.argmax(part > part.max() * .3))) / SR - .0008)

    gap = np.zeros(int(.03 * SR))
    pieces, table, offset, clips = [gap], {}, len(gap), {}
    for gun, variants in guns().items():
        for n, layers in enumerate(variants):
            clip = render(gun, layers)
            clips[f"{gun}.{n}"] = clip
            table.setdefault(gun, []).append([round(offset / SR, 4), round(len(clip) / SR, 4)])
            pieces += [clip, gap]
            offset += len(clip) + len(gap)
        off = np.array(BALANCE[gun]) - np.mean([balance(clips[f"{gun}.{n}"]) for n in range(len(variants))], 0)
        print(f"{gun:9}", "off the balance by", np.round(off, 1).tolist())
    sprite = np.concatenate(pieces).astype(np.float32)
    ogg = os.path.join(ROOT, "public/audio/gunfire.ogg")
    aud.Sound.buffer(sprite.reshape(-1, 1), SR).write(ogg, SR, 1, aud.FORMAT_FLOAT32, aud.CONTAINER_OGG, aud.CODEC_VORBIS, 128000, 4096)
    with open(os.path.join(ROOT, "src/audio/gunfire-cuts.js"), "w") as file:
        file.write("// Generated by scripts/build-gunfire.py. Do not edit by hand.\n"
                   "// gun -> its variants in public/audio/gunfire.ogg: [offset, seconds].\n"
                   f"export const GUNFIRE_SECONDS = {len(sprite) / SR:.4f};\n"
                   "export const GUNFIRE_CUTS = {\n" + "".join(f"  {gun}: {json.dumps(row)},\n" for gun, row in table.items()) + "};\n")
    print(f"{ogg}: {len(sprite) / SR:.1f} s, {os.path.getsize(ogg) / 1024:.0f} KB, {len(clips)} shots")
    if rest:
        np.savez(os.path.join(rest[0], "gunfire.npz"), **clips)


if __name__ == "__main__":
    main()
