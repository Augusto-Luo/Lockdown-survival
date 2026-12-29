"""Cuts and layers the first-person weapon-handling sounds.

  Blender -b --python scripts/build-handling-sounds.py -- <sources dir> [preview dir]

Reads the recordings listed in SOURCES from <sources dir> (they are not in the repository: the
address of each is beside it), and writes public/audio/handling.ogg with its cut table
src/audio/handling-cuts.js. Blender is only used for its `aud` module (decoding, Vorbis) and numpy.

A cue is a list of layers: slices of recordings, each trimmed, pitched, filtered and faded, plus a
little synthesis (a body thump, a ring, the coil). The sum goes through the gun's own voice (tone,
body resonance, saturation), gets a common loudness for that cue, and is trimmed to its attack.
"""
import json
import os
import sys

import numpy as np

SR = 48000
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BSB, FS, OGA = "https://bigsoundbank.com/", "https://freesound.org/s/", "https://opengameart.org/content/"

# file (relative to the sources dir) -> page. Every page states CC0. The freesound files are the
# site's public high-quality previews (cdn.freesound.org/previews/.../<id>_<user>-hq.ogg).
SOURCES = {
    "fs/263513.ogg": FS + "263513/",  # AR15 Various Sounds, wadaltmon
    "fs/393732.ogg": FS + "393732/",  # AR15 M4 Gun Hardware Magazine Movement Sounds, jackthemurray
    "fs/689395.ogg": FS + "689395/",  # Assault Rifle AR15 Airsoft Foley and Firing, Joblez
    "fs/689396.ogg": FS + "689396/",  # M1911 Pistol .45 Airsoft Pistol Foley, Joblez
    "fs/567612.ogg": FS + "567612/",  # .40 Pistol Various Foley, e9118586020
    "fs/567611.ogg": FS + "567611/",  # Single Action Army (SAA) Various Foley, e9118586020
    "fs/151070.ogg": FS + "151070/",  # Desert Eagle .50AE slide release, vabadus
    "fs/460850.ogg": FS + "460850/",  # GUNMech_M1 GARAND HANDLING, MPierluissi
    "fs/460852.ogg": FS + "460852/",  # GUNRif_M1 GARAND DRY FIRE, MPierluissi
    "fs/142892.ogg": FS + "142892/",  # AK47 chambering, ceremonialchapstick
    "fs/218319.ogg": FS + "218319/",  # Winchester 1873, cock and dry fire, SpliceSound
    "fs/706980.ogg": FS + "706980/",  # Realoding a 30-30 Rifle, JesterWhoo
    "fs/370345.ogg": FS + "370345/",  # Mosin Nagant Bolt Action Cycle, Zott820
    "fs/701049.ogg": FS + "701049/",  # Hunting Rifle, Kohnn
    "fs/52202.ogg": FS + "52202/",  # Single Barreled Shotgun Loading, sentryx86
    "fs/842989.ogg": FS + "842989/",  # Airsoft MP5 Empty fire, Sadiquecat
    "fs/842991.ogg": FS + "842991/",  # Airsoft MP5 Mag charging the spring feeder, Sadiquecat
    "fs/767308.ogg": FS + "767308/",  # EQUIPTact_Leather Revolver Holster Equip, Hano_van_Dalen
    "oga/5shell.mp3": OGA + "shotgun-reload-sound-effects",  # "5 Shell Reload.mp3", zer0_sol
    "bsb/1984.flac": BSB + "pistol-cocking-1-s1984.html",  # the BigSoundBank files: Joseph Sardin
    "bsb/1985.flac": BSB + "pistol-cocking-2-s1985.html",
    "bsb/1986.flac": BSB + "pistol-cocking-3-s1986.html",
    "bsb/1988.flac": BSB + "gun-loading-1-s1988.html",
    "bsb/1989.flac": BSB + "gun-loading-2-s1989.html",
    "bsb/1990.flac": BSB + "gun-loading-3-s1990.html",
    "bsb/1991.flac": BSB + "gun-loading-4-s1991.html",
    "bsb/1992.flac": BSB + "pistol-cocking-hammer-1-s1992.html",
    "bsb/1995.flac": BSB + "pistol-disarming-hammer-2-s1995.html",
    "bsb/2003.flac": BSB + "empty-firecracker-gun-1-s2003.html",
    "bsb/2004.flac": BSB + "empty-firecracker-gun-2-s2004.html",
    "bsb/1367.flac": BSB + "bullet-case-7-62mm-on-concrete-1-s1367.html",
    "bsb/1370.flac": BSB + "bullet-case-7-62mm-on-concrete-4-s1370.html",
    "bsb/1506.flac": BSB + "seat-belt-in-s1506.html",
    "bsb/1539.flac": BSB + "barn-lock-unlocking-s1539.html",
    "bsb/1540.flac": BSB + "barn-lock-locking-s1540.html",
    "bsb/1580.flac": BSB + "stapler-on-wood-s1580.html",
    "bsb/0443.flac": BSB + "cutter-s0443.html",
    "bsb/1104.flac": BSB + "synthetic-coat-rubbed-s1104.html",
    "bsb/1267.flac": BSB + "wooden-drawer-1-s1267.html",
    "bsb/1499.flac": BSB + "wooden-drawer-opening-s1499.html",
    "bsb/1500.flac": BSB + "wooden-drawer-closing-s1500.html",
    "bsb/1787.flac": BSB + "flag-1-s1787.html",
    "bsb/1788.flac": BSB + "flag-2-s1788.html",
    "bsb/3061.flac": BSB + "industrial-switch-1-s3061.html",
    "bsb/3062.flac": BSB + "industrial-switch-2-s3062.html",
    "bsb/3063.flac": BSB + "industrial-switch-3-s3063.html",
    "bsb/3442.flac": BSB + "electric-strike-1-s3442.html",
}

# ---- signal helpers ------------------------------------------------------
sources = {}


def load(name, folder):
    import aud
    sound = aud.Sound(os.path.join(folder, name))
    rate, channels = sound.specs
    data = np.asarray((sound.resample(SR, 3) if rate != SR else sound).data(), np.float64)
    data = data.reshape(-1, int(channels))
    return data[:, int(np.argmax((data ** 2).sum(0)))]  # the louder channel: no phase loss


def db(value):
    return 10 ** (value / 20)


def biquad(kind, f, q=0.707, gain=0.0):
    w = 2 * np.pi * f / SR
    c, a = np.cos(w), np.sin(w) / (2 * q)
    if kind == "lp":
        return [(1 - c) / 2, 1 - c, (1 - c) / 2], [1 + a, -2 * c, 1 - a]
    if kind == "hp":
        return [(1 + c) / 2, -1 - c, (1 + c) / 2], [1 + a, -2 * c, 1 - a]
    g = 10 ** (gain / 40)
    return [1 + a * g, -2 * c, 1 - a * g], [1 + a / g, -2 * c, 1 - a / g]


def filtered(x, stages):
    """The causal biquads, applied through their exact frequency response."""
    if not stages:
        return x
    n = 1 << int(np.ceil(np.log2(len(x) + SR // 5)))
    z = np.exp(-2j * np.pi * np.fft.rfftfreq(n))
    spectrum = np.fft.rfft(x, n)
    for b, a in stages:
        spectrum *= (b[0] + b[1] * z + b[2] * z * z) / (a[0] + a[1] * z + a[2] * z * z)
    return np.fft.irfft(spectrum, n)[:len(x)]


def fades(x, head, tail):
    x = x.copy()
    h, t = min(len(x), int(head * SR)), min(len(x), int(tail * SR))
    if h:
        x[:h] *= np.sin(np.linspace(0, np.pi / 2, h)) ** 2
    if t:
        x[-t:] *= np.cos(np.linspace(0, np.pi / 2, t)) ** 2
    return x


def cut(name, start, seconds, gain=0, pitch=1.0, at=0.0, hp=0, lp=0, tail=None, head=0.0015):
    """A slice of a recording at peak 1, then `gain` dB. `pitch` < 1 is lower and longer."""
    source = sources[name]
    x = source[max(0, int(start * SR)):int((start + seconds) * SR)]
    x = x - x.mean()
    if pitch > 1:
        x = filtered(x, [biquad("lp", 20000 / pitch)])
    x = np.interp(np.arange(0, len(x) - 1, pitch), np.arange(len(x)), x)
    x = filtered(x, [biquad("hp", max(hp, 60))] + ([biquad("lp", lp)] if lp else []))
    x = fades(x, head, tail if tail is not None else min(0.05, len(x) / SR * 0.45))
    return at, x / max(1e-9, np.abs(x).max()) * db(gain)


def thump(f, seconds, gain=0, at=0.0, drop=0.6):
    """The weight behind a hit: a short falling sine."""
    t = np.arange(int(seconds * 5 * SR)) / SR
    phase = 2 * np.pi * np.cumsum(f * (drop + (1 - drop) * np.exp(-t / (seconds * 0.7)))) / SR
    x = np.sin(phase) * np.exp(-t / seconds) * (1 - np.exp(-t / 0.0012))
    return at, fades(x, 0, 0.01) / np.abs(x).max() * db(gain)


def coil(f0, f1, seconds, gain=0, at=0.0, attack=0.06):
    """An energy cell coming up (or running down): a gliding hum and its harmonics."""
    t = np.arange(int(seconds * SR)) / SR
    u = t / seconds
    phase = 2 * np.pi * np.cumsum(f0 * (f1 / f0) ** (u ** 0.8)) / SR
    x = sum(level * np.sin(k * phase) for k, level in [(1, 1), (2, 0.5), (3, 0.35), (5, 0.2), (8, 0.16), (13, 0.08)])
    x *= (1 - 0.25 * np.sin(2 * np.pi * 31 * t)) * np.minimum(1, t / attack) * np.cos(u * np.pi / 2) ** 0.8
    return at, x / np.abs(x).max() * db(gain)


def cloth(k, seconds, gain=0, pitch=1.0, at=0.0, lp=3400):
    """Sleeve and webbing: strokes over a synthetic coat, kept dark and under the metal."""
    start = [0.36, 1.40, 2.58, 4.56, 5.08, 6.36, 7.15, 7.90][k % 8]
    return cut("bsb/1104.flac", start, seconds, gain - 8, pitch, at, hp=180, lp=lp, head=0.012, tail=seconds * 0.6)


def swing(k, seconds, gain=0, pitch=1.0, at=0.0):
    """The gun moving through air and against the vest: a shaken nylon flag."""
    name, start = [("bsb/1787.flac", 0.23), ("bsb/1788.flac", 0.13)][k % 2]
    return cut(name, start, seconds, gain, pitch, at, hp=90, lp=2600, head=0.012, tail=seconds * 0.6)


# ---- the guns ------------------------------------------------------------
# hp/lp, tone [(Hz, dB, Q)], body: what a hit sets ringing (lowest and highest mode in Hz, how many,
# decay in s) mixed in at `wet`, drive, and `level`: the gun over or under the common loudness, dB.
VOICES = {
    "m77": dict(hp=130, lp=12500, tone=[(1100, 2.5, 0.9), (6500, -2.5, 0.9)], body=(450, 1700, 8, 0.009), wet=0.25, drive=1.4, level=0),
    "bully": dict(hp=520, lp=17000, tone=[(3600, 4.5, 0.9), (7600, 4, 0.9)], body=(2200, 7200, 8, 0.011), wet=0.3, drive=1.7, level=-1.5),
    "magnum": dict(hp=210, lp=16000, tone=[(1900, 3, 1.0), (4800, 2, 0.9), (420, -2, 1)], body=(1400, 4600, 7, 0.018), wet=0.25, drive=1.5, level=-1),
    "twin_tap": dict(hp=100, lp=10500, tone=[(1250, 4.5, 1.1), (300, 1.5, 0.9), (5500, -1.5, 0.9)], body=(700, 3200, 10, 0.055), wet=0.42, drive=1.5, level=0.5),
    "b33": dict(hp=65, lp=8200, tone=[(240, 3, 0.8), (620, 2.5, 1), (4500, -2, 0.8)], body=(190, 1200, 9, 0.024), wet=0.35, drive=1.7, level=1),
    "longshot": dict(hp=130, lp=11500, tone=[(2500, 3.5, 1.2), (420, -2, 1), (900, 1, 1)], body=(1100, 6200, 12, 0.05), wet=0.2, drive=1.2, level=0),
    "wstr": dict(hp=80, lp=8500, tone=[(420, 4, 0.8), (1000, 2.5, 1)], body=(215, 1050, 8, 0.036), wet=0.4, drive=1.5, level=1),
    "zeus": dict(hp=48, lp=7500, tone=[(120, 2, 0.8), (430, 2, 0.9), (1700, 2.5, 0.9)], body=(95, 900, 10, 0.06), wet=0.35, drive=1.6, level=1.5),
    "lever": dict(hp=130, lp=9000, tone=[(480, 3, 0.9), (2600, 1.5, 1)], body=(360, 1300, 8, 0.013), wet=0.3, drive=1.3, level=-1),
    "revolver": dict(hp=160, lp=13000, tone=[(1500, 2.5, 1), (3150, 2, 1.2)], body=(1500, 6000, 9, 0.026), wet=0.22, drive=1.4, level=-0.5),
}

# The loudness of each cue over its loudest 50 ms, dB below full scale, and the ceiling its peak is
# held to. (The rifle's own shot measures -11 on the same bus, a footstep -18.)
LOUDNESS = {
    "start": -27, "grip": -26, "release": -19.5, "stow": -26, "fresh": -26, "knock": -23, "seat": -16.5, "tap": -20.5,
    "rack": -18.5, "home": -16, "end": -23.5, "draw": -22, "holster": -25, "aim": -32, "lower": -33, "dry": -25.5,
    "unclamp": -20, "clamp": -18, "spin": -23, "lift": -21, "pull": -18.5, "push": -19.5, "lock": -18,
    "latch": -21, "open": -16, "shell": -18.5, "snap": -14.5, "round": -25, "drop": -24,
}
PEAK = 0.82

# ---- in the player's own hands -------------------------------------------
# Every gun but the two Hounds is heard from half a metre: louder than LOUDNESS, full from the knock
# of the receiver to the click of the catch, and never a bare hit: small steel answers it, then the
# loose parts and the glove settle. Each gun has its own small steel.
#   pitch: of all of it. click: [(file, second)] for the catch or sear inside a contact. loose: [(file,
#   second)] of parts shaken. knock: (Hz, s) of the receiver. balance: dB of the whole in each of
#   BANDS; a clip is taken most of the way there and keeps the rest of its own colour.
BANDS = [(80, 160), (160, 320), (320, 640), (640, 1250), (1250, 2500), (2500, 5000), (5000, 10000), (10000, 18000)]
AR, MP5, FEED = "fs/689395.ogg", "fs/842989.ogg", "fs/842991.ogg"
M4, COLT = "fs/393732.ogg", "fs/689396.ogg"
CLOSE = {
    "m77": dict(pitch=1.0, click=[(AR, 19.955), (AR, 21.09)], loose=[(AR, 38.56), (M4, 18.16)], knock=(150, .022),
                balance=[-15, -12, -10, -7.5, -6.5, -7, -9, -17]),
    "bully": dict(pitch=1.25, click=[(MP5, 10.86), (MP5, 22.91)], loose=[(FEED, 3.12), (FEED, 6.0)], knock=(230, .012),
                  balance=[-26, -20, -14, -10, -6.5, -5, -6, -11]),
    "magnum": dict(pitch=.95, click=[(COLT, 27.445), (COLT, 23.395)], loose=[(FEED, 9.68), (AR, 22.08)], knock=(190, .016),
                   balance=[-20, -15, -11.5, -8.5, -5.5, -6, -8.5, -14]),
    "twin_tap": dict(pitch=.88, click=[(AR, 22.36), (AR, 21.09)], loose=[(AR, 86.72), (AR, 38.56)], knock=(150, .024),
                     balance=[-15, -11.5, -9, -6.5, -6.5, -8, -10, -17]),
    "b33": dict(pitch=.72, click=[(AR, 19.955), (AR, 22.36)], loose=[(AR, 38.56), (M4, 8.16)], knock=(104, .034),
                balance=[-10, -8.5, -8.5, -7.5, -8, -9, -12, -21]),
    "longshot": dict(pitch=.9, click=[(COLT, 23.395), (AR, 21.09)], loose=[(M4, 6.56), (AR, 22.08)], knock=(148, .02),
                     balance=[-18, -14, -11.5, -8, -6, -6.5, -8, -14]),
    "wstr": dict(pitch=.78, click=[(AR, 21.09), (COLT, 27.445)], loose=[(M4, 18.16), (AR, 86.72)], knock=(124, .034),
                 balance=[-11, -8, -8, -7.5, -8, -8.5, -10.5, -19]),
    "zeus": dict(pitch=.6, click=[(AR, 22.36), (MP5, 22.91)], loose=[(AR, 86.72), (FEED, 4.48)], knock=(74, .055),
                 balance=[-8, -8.5, -8.5, -8, -8, -9, -12, -21]),
}
LIFT = {"start": 6, "grip": 6, "stow": 6, "fresh": 6, "end": 4.5, "draw": 4.5, "holster": 4, "aim": 5, "lower": 5, "dry": 4,
        "round": 4, "spin": 3, "knock": 4, "release": 4, "tap": 4.5, "unclamp": 3.5, "latch": 4}  # the other cues: 3
STEEL = {"release", "seat", "tap", "rack", "home", "unclamp", "clamp", "lift", "pull", "push", "lock", "latch", "open", "shell", "snap", "dry", "knock"}


def close(gun, cue, take):
    """What a contact, or a handful of gun, sounds like from behind it: the layers `cues` leaves out."""
    own = CLOSE[gun]
    pitch, (file, at), (parts, shaken) = own["pitch"], own["click"][take % 2], own["loose"][take % 2]
    if cue not in STEEL:
        if cue in ("aim", "lower", "grip"):
            return [cut(parts, shaken, .09, -9, pitch * 1.1, .015, hp=500, head=.01)]
        return [cut(parts, shaken, .26, -7, pitch, .05, hp=350, head=.03, tail=.16), swing(take, .28, -8, pitch, .02)]
    small = cue in ("knock", "dry", "lift", "latch", "tap")
    # A pull or a push is a stroke: its steel is at the far end of it.
    late = {"rack": .05, "pull": .11, "push": .19, "shell": .06}.get(cue, 0)
    layers = [
        cut(file, at - .002, .05, -8 if small else -4, pitch * 1.12, late, hp=900, head=.0008),
        cut(parts, shaken, .1 if small else .24, -15 if small else -11, pitch, late + .016, hp=450, head=.008, tail=.07 if small else .17),
    ]
    if not small:
        hz, seconds = own["knock"]
        layers += [thump(hz, seconds, -2, late, .7), cloth(take + 2, .22, -4, pitch, late + .03, lp=5200)]
    return layers


def toward(x, want, share):
    """Brings the energy of `x` in each of BANDS `share` of the way to `want`."""
    for _ in range(3):
        power, f = np.abs(np.fft.rfft(x, 1 << 16)) ** 2, np.fft.rfftfreq(1 << 16, 1 / SR)
        have = np.array([power[(f >= low) & (f < high)].sum() for low, high in BANDS])
        off = np.clip((np.array(want) - 10 * np.log10(have / have.sum() + 1e-9)) * share, -9, 12)
        x = filtered(x, [biquad("peak", np.sqrt(low * high), 1.1, gain * .55) for (low, high), gain in zip(BANDS, off)])
    return x
# Cues that are a contact.
HITS = {"grip", "knock", "seat", "tap", "home", "end", "dry", "clamp", "lift", "lock", "latch", "open", "snap", "drop"}


def cues():
    """{gun: {cue: [variant, ...]}}, a variant being a list of layers."""
    ar, m4, lt = "fs/263513.ogg", "fs/393732.ogg", "fs/689395.ogg"
    p40, colt, saa, eagle = "fs/567612.ogg", "fs/689396.ogg", "fs/567611.ogg", "fs/151070.ogg"
    garand, dry1, ak = "fs/460850.ogg", "fs/460852.ogg", "fs/142892.ogg"
    mosin, hunt, brk, shells = "fs/370345.ogg", "fs/701049.ogg", "fs/52202.ogg", "oga/5shell.mp3"
    w73, tube, hide = "fs/218319.ogg", "fs/706980.ogg", "fs/767308.ogg"
    b = lambda n: f"bsb/{n}.flac"
    guns = {}

    # M77: a mid-weight rifle, polymer magazine in an alloy receiver.
    guns["m77"] = {
        "start": [[cloth(0, .3, 0), cut(m4, 12.52, .16, -5, .95, .05)], [cloth(1, .3, 0), cut(m4, 13.42, .12, -5, .95, .07)]],
        "grip": [[cut(lt, 12.17, .09, 0, 1.1, lp=3500), cloth(2, .1, -9)], [cut(lt, 47.27, .09, 0, 1.15, lp=3500), cloth(3, .1, -9)]],
        "release": [[cut(ar, .235, .24, 0), cut(m4, 8.28, .1, -10, .9, .06)], [cut(ar, 2.24, .2, 0), cut(m4, 8.28, .1, -10, 1, .05)]],
        "stow": [[cloth(3, .27, 0, .9), cut(lt, 12.17, .12, -5, 1, .11, lp=1800), cloth(4, .2, -3, 1, .2)], [cloth(5, .3, 0, .95), cut(lt, 47.27, .12, -5, 1, .09, lp=1800), cloth(6, .2, -3, 1, .19)]],
        "fresh": [[cloth(2, .24, 0, .95), cut(m4, 12.94, .12, -4, .95, .1)], [cloth(7, .24, 0, .95), cut(m4, 13.42, .12, -4, .9, .1)]],
        "knock": [[cut(ar, 1.035, .1, 0)], [cut(m4, 4.985, .08, 0, .92)]],
        "tap": [[cut(lt, 47.27, .1, 0, 1.05, lp=4200), cut(m4, 9.15, .1, -4, .95)], [cut(lt, 12.17, .1, 0, 1.0, lp=4200), cut(m4, 15.08, .09, -4, .95)]],
        "seat": [[cut(ar, 1.565, .17, 0), cut(m4, 15.08, .09, -4, .92), thump(165, .018, -7)], [cut(ar, 2.865, .18, 0), cut(m4, 9.15, .12, -4, .92), thump(155, .018, -7)]],
        "rack": [[cut(ar, 3.45, .15, 0), cut(m4, 1.0, .15, -5)], [cut(ar, 3.45, .15, 0, .95), cut(m4, 16.15, .12, -4)]],
        "home": [[cut(ar, 3.64, .2, 0), cut(m4, 1.37, .1, -3, .92), thump(190, .014, -8)], [cut(ar, 4.26, .13, 0), cut(m4, 16.63, .1, -3, .92), thump(180, .014, -8)]],
        "end": [[cut(lt, 25.2, .13, 0, 1.25, lp=2600), cut(m4, 12.94, .12, -7, .95, .07)], [cut(lt, 47.27, .12, 0, 1.1, lp=2600), cut(m4, 13.0, .12, -7, .95, .08)]],
        "draw": [[swing(0, .3, -1, 1.1), cut(m4, 6.86, .28, 0, .93, .05), cloth(1, .25, -5)], [swing(1, .3, -1, 1), cut(m4, 10.98, .17, 0, .93, .08), cloth(6, .25, -5)]],
        "holster": [[cloth(2, .3, 0), swing(1, .28, -3), cut(m4, 12.52, .14, -5, .9, .1)]],
        "aim": [[cloth(4, .1, 0), cut(m4, 12.97, .06, -3, 1, .03)], [cloth(6, .1, 0), cut(m4, 13.44, .06, -3, 1, .04)]],
        "lower": [[cloth(5, .1, 0), cut(m4, 14.77, .05, -7, .9, .03)]],
        "dry": [[cut(m4, 3.065, .06, 0), cut(b("1992"), .08, .03, -6, .85)], [cut(m4, 4.625, .05, 0, .95), cut(b("1992"), .08, .03, -4, .8)]],
    }

    # BULLY: stamped sheet and a long thin magazine; everything is short, high and loose.
    guns["bully"] = {
        "start": [[cloth(6, .18, -4, 1.2), cut(b("0443"), 11.03, .03, 0, 1.1, .04), cut(b("0443"), 12.64, .04, -4, 1.1, .1)], [cloth(7, .18, -4, 1.2), cut(b("0443"), 14.235, .03, 0, 1.1, .05), cut(b("0443"), 13.485, .03, -4, 1.1, .11)]],
        "grip": [[cut(p40, .745, .05, 0, 1.3), cloth(2, .06, -8, 1.3)], [cut(p40, 5.5, .05, 0, 1.3), cloth(4, .06, -8, 1.3)]],
        "release": [[cut(p40, 8.21, .03, -2, 1.3), cut(b("0443"), 5.44, .13, 0, 1.35, .015)], [cut(p40, 10.6, .03, -2, 1.3), cut(b("0443"), 2.94, .13, 0, 1.3, .015)]],
        "stow": [[cloth(0, .16, 0, 1.25), cut(p40, .84, .06, -2, 1.3, .08), cloth(1, .13, -3, 1.3, .13)], [cloth(3, .16, 0, 1.25), cut(p40, 24.24, .06, -2, 1.3, .07), cloth(5, .13, -3, 1.3, .12)]],
        "fresh": [[cloth(4, .16, 0, 1.25), cut(b("0443"), 14.235, .03, -2, 1.1, .08)], [cloth(7, .16, 0, 1.25), cut(b("0443"), 13.485, .03, -2, 1.1, .08)]],
        "knock": [[cut(b("1990"), .37, .035, 0, 1.3)], [cut(b("1988"), .18, .035, 0, 1.35)]],
        "seat": [[cut(p40, 9.38, .06, 0, 1.25), cut(b("1580"), .14, .06, -5, 1.25), cut(b("0443"), .72, .09, -7, 1.2, .028), cut(b("1990"), .42, .07, -3, 1.3, .035)], [cut(p40, 2.74, .06, 0, 1.25), cut(b("1580"), .14, .05, -5, 1.35), cut(b("0443"), 6.5, .09, -7, 1.2, .028), cut(b("1988"), .27, .08, -3, 1.3, .035)]],
        "tap": [[cut(p40, 5.955, .05, 0, 1.3)], [cut(p40, 11.84, .05, 0, 1.3)]],
        "rack": [[cut(b("1986"), .07, .1, 0, 1.25), cut(b("0443"), 1.83, .09, -8, 1.4)], [cut(b("1985"), .08, .1, 0, 1.25), cut(b("0443"), 4.67, .09, -8, 1.4)]],
        "home": [[cut(b("1986"), .3, .08, 0, 1.2), cut(p40, 22.66, .05, -3, 1.3), cut(b("1984"), 1.47, .06, -5, 1.35, .04)], [cut(b("1984"), 1.46, .08, 0, 1.2), cut(p40, 44.41, .05, -3, 1.3), cut(b("1986"), .31, .06, -5, 1.35, .04)]],
        "end": [[cut(p40, 20.4, .04, 0, 1.2), cut(b("0443"), 14.235, .03, -5, 1.1, .05)], [cut(p40, 21.4, .04, 0, 1.2), cut(b("0443"), 11.03, .03, -5, 1.1, .06)]],
        "draw": [[cloth(1, .16, -5, 1.3), cut(p40, 27.2, .2, 0, 1.25, .03)], [cloth(5, .16, -5, 1.3), cut(p40, 46.04, .17, 0, 1.25, .04)]],
        "holster": [[cloth(0, .2, 0, 1.2), cut(p40, 24.24, .14, 0, 1.2, .05)]],
        "aim": [[cloth(3, .07, -4, 1.3), cut(b("0443"), 14.235, .02, 0, 1.2, .02)], [cloth(7, .07, -4, 1.3), cut(b("0443"), 13.485, .02, 0, 1.2, .025)]],
        "lower": [[cloth(1, .07, 0, 1.3), cut(b("0443"), 12.64, .03, -4, 1.2, .02)]],
        "dry": [[cut(b("2003"), .08, .03, 0, 1.2), cut(p40, 14.335, .02, -8, 1.3)], [cut(b("2004"), .09, .035, 0, 1.2), cut(p40, 14.335, .02, -8, 1.2)]],
    }

    # MAGNUM: one dense block of steel; small and quick, brighter than any long gun.
    guns["magnum"] = {
        "start": [[cloth(4, .2, 0, 1.1), cut(p40, 18.43, .06, -3, 1, .06)], [cloth(7, .2, 0, 1.1), cut(p40, 18.81, .04, -3, 1, .07)]],
        "release": [[cut(p40, 16.44, .13, 0, 1.0), cut(colt, 27.45, .02, -6)], [cut(b("1991"), .25, .06, -3, 1), cut(p40, 24.24, .15, 0, 1.0, .02)]],
        "stow": [[cloth(2, .2, 0, 1.05), cut(p40, 19.3, .1, -4, .95, .1), cloth(3, .16, -3, 1.05, .17)], [cloth(6, .2, 0, 1.05), cut(p40, 20.05, .1, -4, .95, .1), cloth(0, .16, -3, 1.05, .17)]],
        "fresh": [[cloth(5, .18, 0, 1.05), cut(p40, 18.81, .05, -3, 1, .09)], [cloth(1, .18, 0, 1.05), cut(p40, 18.43, .06, -3, 1, .09)]],
        "knock": [[cut(b("1989"), .11, .045, 0)], [cut(b("1991"), .25, .045, 0, .95)]],
        "seat": [[cut(p40, 2.735, .06, 0, .95), cut(b("1989"), .3, .1, -3, .95), thump(230, .01, -9)], [cut(p40, 9.38, .07, 0, .92), cut(b("1991"), .47, .1, -3, .95), thump(220, .01, -9)]],
        "home": [[cut(colt, 35.4, .08, 0, .72, lp=8000), cut(p40, 22.655, .06, 0, .78), cut(eagle, .07, .14, -12, .85, lp=5000), thump(230, .01, -10)], [cut(colt, 33.88, .08, 0, .72, lp=8000), cut(p40, 44.405, .06, 0, .78), cut(eagle, .07, .14, -12, .8, lp=5000), thump(220, .01, -10)]],
        "end": [[cut(p40, 31.5, .04, 0, .9, lp=5000), cloth(5, .1, -6, 1.1, .02)], [cut(p40, 40.7, .05, 0, .9, lp=5000), cloth(1, .1, -6, 1.1, .02)]],
        "draw": [[cloth(3, .2, -2, 1.1), cut(b("1995"), .08, .05, -2, .9, .09), cut(p40, 27.2, .12, -3, 1, .04)], [cloth(5, .2, -2, 1.1), cut(b("1995"), .08, .05, -2, .95, .1), cut(p40, 47.73, .12, -3, 1, .04)]],
        "holster": [[cloth(1, .22, 0, 1), cut(hide, 4.34, .2, -2, 1.1, .03), cut(p40, 18.43, .06, -6, .9, .15)]],
        "aim": [[cloth(2, .08, 0, 1.2), cut(p40, 18.43, .03, -4, 1.1, .03)], [cloth(0, .08, 0, 1.2), cut(p40, 18.81, .03, -4, 1.1, .03)]],
        "lower": [[cloth(7, .08, 0, 1.15), cut(p40, 18.81, .03, -3, 1, .02)]],
        "dry": [[cut(b("1992"), .08, .035, 0, .9), cut(colt, 27.45, .015, -3)], [cut(b("1995"), .08, .045, 0, 1), cut(colt, 27.45, .015, -3, .93)]],
    }

    # TWIN TAP: a battle rifle; milled steel that rings a little, a stiff bolt handle.
    guns["twin_tap"] = {
        "start": [[cloth(5, .3, -1, .95), cut(garand, 15.48, .2, 0, .95, .05, hp=300)], [cloth(2, .3, -1, .95), cut(garand, 14.86, .17, 0, .95, .06, hp=300)]],
        "grip": [[cut(garand, 4.16, .1, 0, 1.05, lp=2600), cloth(6, .1, -8)], [cut(garand, 4.16, .1, 0, .95, lp=2600), cloth(4, .1, -8)]],
        "release": [[cut(lt, 19.35, .11, 0, .95), cut(garand, 22.52, .11, -4, .95, .05, hp=250)], [cut(lt, 24.43, .11, 0, .95), cut(garand, 19.07, .11, -4, .95, .05, hp=250)]],
        "stow": [[cloth(1, .28, 0, .85), cut(garand, 4.16, .12, -4, .9, .12, lp=1800), cloth(7, .24, -3, .9, .22)], [cloth(3, .28, 0, .85), cut(garand, 4.16, .12, -4, .85, .13, lp=1800), cloth(5, .24, -3, .9, .22)]],
        "fresh": [[cloth(0, .26, 0, .9), cut(garand, 15.48, .16, -4, .95, .1, hp=300)], [cloth(4, .26, 0, .9), cut(garand, 14.86, .16, -4, .95, .1, hp=300)]],
        "tap": [[cut(garand, 4.16, .1, 0, 1, lp=3600), cut(garand, 24.71, .1, -4, .9)], [cut(garand, 4.16, .1, 0, .92, lp=3600), cut(garand, 32.53, .1, -4, .9)]],
        "knock": [[cut(garand, 31.44, .1, 0, .95, hp=250)], [cut(garand, 29.95, .1, 0, 1, hp=250)]],
        "seat": [[cut(lt, 19.93, .3, 0, .78, tail=.16), cut(garand, 32.53, .12, -5, .8), thump(150, .02, -10)], [cut(lt, 21.0, .3, 0, .78, tail=.16), cut(garand, 24.71, .12, -5, .8), thump(140, .02, -10)]],
        "rack": [[cut(ak, 2.24, .16, 0, .95), cut(garand, 21.77, .13, -4, .95, hp=250)], [cut(ak, 4.60, .16, 0, .95), cut(garand, 21.77, .13, -4, .9, hp=250)]],
        "home": [[cut(garand, 11.24, .13, -3, .85, hp=200), cut(lt, 24.61, .3, 0, .82, tail=.16), thump(170, .016, -10)], [cut(garand, 3.0, .11, -3, .85), cut(lt, 23.38, .3, 0, .82, tail=.16), thump(160, .016, -10)]],
        "end": [[cut(garand, 4.16, .11, 0, 1.1, lp=2400), cut(garand, 16.15, .16, -5, .95, .06, hp=300)], [cut(garand, 4.16, .11, 0, 1, lp=2400), cut(garand, 15.48, .16, -5, .95, .07, hp=300)]],
        "draw": [[swing(1, .3, -2, .95), cut(garand, 16.72, .32, 0, .95, .04, hp=250)], [swing(0, .3, -2, .95), cut(garand, 12.81, .32, 0, .95, .04, hp=250)]],
        "holster": [[cloth(4, .3, 0, .9), cut(garand, 25.38, .3, -1, .92, .05, hp=300)]],
        "aim": [[cloth(0, .11, 0), cut(garand, 14.66, .05, -2, 1, .03, hp=400)], [cloth(6, .11, 0), cut(garand, 7.38, .04, -2, 1, .04, hp=400)]],
        "lower": [[cloth(2, .11, 0), cut(garand, 7.38, .04, -5, .9, .03, hp=400)]],
        "dry": [[cut(dry1, .31, .06, 0)], [cut(dry1, 1.56, .06, 0, .97)]],
    }

    # B33: the heavy volley rifle; a big box magazine, thick parts, low and slack.
    guns["b33"] = {
        "start": [[cloth(7, .34, -2, .75, lp=4000), cut(garand, 24.99, .1, -3, .6, .02), cut(lt, 25.2, .15, -2, .8, .1, lp=1400)], [cloth(0, .34, -2, .75, lp=4000), cut(garand, 34.02, .15, -3, .6, .03), cut(lt, 25.2, .15, -2, .75, .11, lp=1400)]],
        "grip": [[cut(lt, 25.2, .12, 0, .85, lp=1700)], [cut(lt, 12.17, .12, 0, .8, lp=1700)]],
        "release": [[cut(ar, .235, .2, 0, .68), cut(b("1539"), 2.24, .22, -3, .95, .03)], [cut(ar, 2.24, .18, 0, .68), cut(b("1540"), 1.59, .22, -3, .95, .03)]],
        "stow": [[cloth(2, .3, -1, .7, lp=3500), cut(lt, 25.2, .2, 0, .7, .14, lp=1100), cloth(6, .28, -4, .75, .26, lp=3500)], [cloth(4, .3, -1, .7, lp=3500), cut(lt, 47.27, .2, 0, .7, .14, lp=1100), cloth(1, .28, -4, .75, .26, lp=3500)]],
        "fresh": [[cloth(3, .32, 0, .7, lp=3500), cut(garand, 34.02, .15, -4, .62, .12)], [cloth(0, .32, 0, .7, lp=3500), cut(garand, 24.99, .15, -4, .62, .12)]],
        "knock": [[cut(ar, 1.035, .1, 0, .66), thump(170, .014, -10)], [cut(m4, 15.08, .09, 0, .62), thump(160, .014, -10)]],
        "seat": [[cut(ar, 1.565, .18, 0, .66), cut(b("1540"), 1.29, .16, -1, .85), thump(98, .034, -7)], [cut(ar, 2.865, .18, 0, .66), cut(b("1540"), .67, .2, -1, .85), thump(92, .034, -7)]],
        "tap": [[cut(b("1540"), 1.6, .15, 0, .9), cut(garand, 31.44, .1, -4, .7)], [cut(b("1539"), 2.25, .15, 0, .85), cut(garand, 22.52, .1, -4, .7)]],
        "rack": [[cut(ak, 6.37, .16, -4, .6, lp=3000), cut(b("1540"), .67, .16, 0, 1), cut(mosin, .75, .13, -6, .7)], [cut(ak, 9.84, .16, -4, .6, lp=3000), cut(b("1539"), 2.24, .17, 0, .95), cut(mosin, 6.39, .13, -6, .7)]],
        "home": [[cut(ar, 3.64, .2, 0, .66), cut(b("1540"), 1.29, .15, -2, .95), thump(112, .028, -7)], [cut(ar, 4.26, .13, 0, .64), cut(b("1539"), 2.25, .2, -2, .95), thump(106, .028, -7)]],
        "end": [[cut(lt, 25.2, .2, 0, .8, lp=1500), cut(garand, 34.02, .2, -6, .65, .08)], [cut(lt, 12.17, .16, 0, .75, lp=1500), cut(garand, 25.38, .2, -6, .65, .08)]],
        "draw": [[swing(0, .4, -1, .75), cut(garand, 24.99, .3, -2, .62, .04), cut(b("1539"), 2.25, .2, -3, .8, .2)], [swing(1, .4, -1, .7), cut(garand, 17.27, .3, -2, .62, .04), cut(b("1540"), 1.6, .2, -3, .8, .2)]],
        "holster": [[cloth(3, .4, 0, .7, lp=3500), cut(lt, 25.2, .2, 0, .7, .14, lp=1100), cut(garand, 25.38, .25, -4, .62, .06)]],
        "aim": [[cloth(5, .13, 0, .75, lp=3500), cut(garand, 14.66, .05, -2, .65, .04)], [cloth(7, .13, 0, .75, lp=3500), cut(garand, 7.38, .05, -2, .65, .05)]],
        "lower": [[cloth(1, .13, 0, .7, lp=3500), cut(garand, 7.38, .05, -4, .6, .03)]],
        "dry": [[cut(dry1, .31, .06, 0, .68), thump(180, .012, -12)], [cut(dry1, 2.48, .06, 0, .66), thump(170, .012, -12)]],
    }

    # LONGSHOT: a bolt rifle; long oiled strokes that stop dead, each with a clean ring behind it.
    guns["longshot"] = {
        "start": [[cloth(0, .36, 0, .85, lp=4500), cut(hunt, 55.22, .16, -4, .9, .1)], [cloth(3, .36, 0, .85, lp=4500), cut(hunt, 40.74, .14, -4, .9, .1)]],
        "grip": [[cut(hunt, 36.79, .08, 0, .95, lp=2400), cloth(5, .12, -7, .9)], [cut(hunt, 38.51, .1, 0, .95, lp=2400), cloth(1, .12, -7, .9)]],
        "release": [[cut(hunt, 14.04, .05, -3), cut(hunt, 14.13, .3, 0, .95, .045)], [cut(hunt, 9.785, .05, -3), cut(hunt, 15.27, .22, 0, .95, .045)]],
        "stow": [[cloth(6, .3, 0, .8, lp=4000), cut(hunt, 36.79, .08, -5, .8, .18, lp=1800), cloth(2, .24, -5, .8, .24, lp=4000)], [cloth(7, .3, 0, .8, lp=4000), cut(hunt, 38.51, .1, -5, .8, .18, lp=1800), cloth(4, .24, -5, .8, .24, lp=4000)]],
        "fresh": [[cloth(1, .3, 0, .85, lp=4500), cut(hunt, 54.05, .06, -6, .9, .12)], [cloth(5, .3, 0, .85, lp=4500), cut(hunt, 53.48, .1, -6, .9, .1)]],
        "knock": [[cut(hunt, 39.05, .11, 0, .92)], [cut(hunt, 21.31, .12, 0, .92)]],
        "seat": [[cut(hunt, 26.765, .2, 0, 1), cut(hunt, 16.515, .16, -4, .95, .012), thump(150, .016, -12)], [cut(hunt, 27.655, .2, 0, 1), cut(hunt, 14.725, .16, -4, .95, .012), thump(145, .016, -12)]],
        "lift": [[cut(mosin, .1, .1, 0, .95), cut(hunt, 9.785, .06, -3)], [cut(mosin, 5.77, .1, 0, .95), cut(hunt, 36.79, .08, -3)]],
        # scrape back, then the stop 0.11 s in, where the bolt reaches the end of its travel
        "pull": [[cut(mosin, 2.16, .1, -4, .95, head=.004), cut(hunt, 10.295, .2, 0, .95, .11), cut(mosin, .46, .14, -4, .95, .11)], [cut(mosin, 4.2, .1, -4, .95, head=.004), cut(hunt, 14.14, .2, 0, .95, .11), cut(mosin, 6.04, .16, -4, .95, .07)]],
        "push": [[cut(mosin, .72, .26, 0, .8, head=.004), cut(hunt, 10.68, .06, -5, 1, .19)], [cut(mosin, 6.32, .28, 0, .8, head=.004), cut(hunt, 14.37, .06, -5, 1, .2)]],
        "lock": [[cut(hunt, 10.975, .24, 0, .74, tail=.12), cut(mosin, 1.15, .16, -7, .8), thump(150, .02, -12)], [cut(hunt, 45.63, .24, 0, .74, tail=.12), cut(mosin, 6.72, .16, -7, .8), thump(145, .02, -12)]],
        "end": [[cut(hunt, 38.51, .12, 0, .9, lp=2600), cloth(4, .2, -6, .85, .05)], [cut(hunt, 36.79, .1, 0, .88, lp=2600), cloth(6, .2, -6, .85, .05)]],
        "draw": [[swing(1, .42, 0, .85), cut(hunt, 57.71, .34, -1, .92, .05), cloth(2, .34, -5, .85)], [swing(0, .42, 0, .85), cut(hunt, 43.95, .25, -1, .92, .1), cloth(0, .34, -5, .85)]],
        "holster": [[cloth(7, .42, 0, .8, lp=4500), swing(0, .36, -3, .8), cut(hunt, 39.05, .12, -7, .9, .2)]],
        "aim": [[cloth(1, .15, 0, .85, lp=4500), cut(hunt, 54.05, .04, -3, .9, .05)], [cloth(3, .15, 0, .85, lp=4500), cut(hunt, 53.48, .05, -4, .9, .05)]],
        "lower": [[cloth(6, .15, 0, .85, lp=4500), cut(hunt, 53.48, .05, -5, .85, .04)]],
        "dry": [[cut(hunt, 9.785, .06, 0, .92), cut(b("1992"), .08, .03, -4, .7)], [cut(hunt, 16.515, .07, 0, 1), cut(b("1992"), .08, .03, -4, .68)]],
    }

    # WSTR: a break-action double; hollow barrels on a wooden-sounding stock, brass-headed shells.
    guns["wstr"] = {
        "start": [[cloth(2, .3, 0, .85, lp=4000), cut(b("1267"), 1.95, .14, -4, 1, .08, lp=1500)], [cloth(5, .3, 0, .85, lp=4000), cut(b("1267"), .2, .14, -4, 1, .08, lp=1500)]],
        "latch": [[cut(brk, 10.885, .05, 0, .85), cut(b("1995"), .08, .04, -4, .7)], [cut(brk, 13.72, .05, 0, .85), cut(b("1995"), .08, .04, -4, .65)]],
        "open": [[cut(brk, .375, .12, 0, .72), cut(b("1499"), .3, .22, -11, 1.2, lp=3000), thump(118, .034, -8), cut(b("1370"), .06, .1, -13, .6, .06, lp=5000)], [cut(brk, 5.385, .12, 0, .72), cut(b("1500"), .26, .22, -11, 1.2, lp=3000), thump(112, .034, -8), cut(b("1367"), .07, .1, -13, .6, .06, lp=5000)]],
        "stow": [[cloth(4, .2, 0, .85, lp=4000), cut(b("1370"), .06, .12, -8, .65, .07, lp=4500)], [cloth(6, .2, 0, .85, lp=4000), cut(b("1367"), .07, .12, -8, .65, .08, lp=4500)]],
        # the hull slides down the chamber, then its rim meets the barrel 0.06 s in
        "shell": [[cut(shells, 2.02, .09, -7, .8, head=.004), cut(brk, 11.73, .07, 0, .72, .06), thump(236, .016, -13, .06, .95)], [cut(shells, 3.1, .09, -7, .8, head=.004), cut(brk, 2.685, .06, 0, .68, .06), thump(228, .016, -13, .06, .95)]],
        "snap": [[cut(brk, 8.265, .13, 0, .74), cut(b("1500"), .26, .26, -9, 1.15, lp=3500), cut(shells, 1.05, .2, -3, .72), thump(150, .03, -9)], [cut(brk, 5.385, .13, 0, .7), cut(b("1500"), .26, .26, -9, 1.1, lp=3500), cut(shells, 1.05, .2, -3, .68), thump(145, .03, -9)]],
        "end": [[cut(b("1267"), 1.95, .16, 0, 1.05, lp=1900), cloth(0, .16, -5, .85, .04)], [cut(b("1267"), 4.42, .16, 0, 1.05, lp=1900), cloth(3, .16, -5, .85, .04)]],
        "draw": [[swing(0, .34, 0, .85), cut(b("1267"), 6.42, .2, -2, 1, .1, lp=2000), cut(brk, 13.72, .05, -8, .8, .14)], [swing(1, .34, 0, .85), cut(b("1267"), 1.95, .2, -2, 1, .1, lp=2000), cut(brk, 10.885, .05, -8, .8, .13)]],
        "holster": [[cloth(1, .34, 0, .8, lp=4000), cut(b("1267"), 4.42, .18, -1, .95, .12, lp=1700)]],
        "aim": [[cloth(7, .12, 0, .85, lp=4000), cut(b("1267"), .2, .07, -4, 1.2, .03, lp=1900)], [cloth(2, .12, 0, .85, lp=4000), cut(b("1267"), 4.42, .07, -4, 1.2, .03, lp=1900)]],
        "lower": [[cloth(4, .12, 0, .8, lp=4000), cut(b("1267"), .2, .07, -4, 1.1, .03, lp=1900)]],
        "dry": [[cut(brk, 3.665, .05, 0, .72), thump(240, .012, -14, 0, .95)], [cut(brk, 2.685, .05, 0, .72), thump(232, .012, -14, 0, .95)]],
    }

    # ZEUS: a rail gun fed by a heavy cell behind two clamps; slabs of metal, then the coil wakes.
    guns["zeus"] = {
        "start": [[cloth(3, .42, -4, .65, lp=2800), cut(b("1539"), .16, .4, 0, .8, .04)], [cloth(6, .42, -4, .65, lp=2800), cut(b("1540"), 2.2, .1, -3, .8, .1), cut(b("1539"), .3, .36, 0, .75, .06)]],
        "unclamp": [[cut(b("1506"), .82, .05, -2, .45), cut(b("1540"), .67, .24, 0, .7), cut(b("3442"), .03, .06, -9, .7)], [cut(b("1540"), .67, .24, 0, .66), cut(b("3442"), .2, .06, -9, .7)]],
        "release": [[cut(b("1539"), 1.0, .4, 0, .85), cut(ar, .235, .2, -3, .5), coil(210, 48, .42, -12, .02, .01), thump(66, .05, -10)], [cut(b("1539"), 2.24, .34, 0, .8), cut(ar, 2.24, .18, -3, .5), coil(200, 46, .42, -12, .02, .01), thump(63, .05, -10)]],
        "stow": [[cloth(0, .36, -3, .62, lp=2600), thump(74, .05, -7, .16), cut(b("1539"), .16, .3, -4, .7, .1)], [cloth(5, .36, -3, .62, lp=2600), thump(70, .05, -7, .16), cut(b("1539"), .3, .3, -4, .7, .1)]],
        "fresh": [[cloth(4, .36, -3, .65, lp=2600), cut(b("1539"), 1.9, .16, 0, .7, .1)], [cloth(1, .36, -3, .65, lp=2600), cut(b("1540"), .2, .1, 0, .7, .1)]],
        "knock": [[cut(b("1540"), 1.29, .13, 0, .7), thump(96, .026, -9)], [cut(b("1539"), 2.24, .14, 0, .75), thump(90, .026, -9)]],
        "seat": [[cut(b("3061"), .0, .3, 0, .85), cut(brk, 8.265, .13, -2, .5), cut(b("1539"), 1.0, .3, -5, .7), thump(58, .07, -7)], [cut(b("3062"), .0, .3, 0, .85), cut(brk, 5.385, .13, -2, .5), cut(b("1539"), 1.0, .3, -5, .68), thump(56, .07, -7)]],
        "clamp": [[cut(b("1506"), .82, .05, -3, .42), cut(b("1540"), 1.29, .2, 0, .66), cut(b("3063"), .0, .16, -4, .8), thump(84, .036, -10)], [cut(b("1540"), .67, .24, 0, .6), cut(b("3063"), .0, .16, -4, .75), thump(80, .036, -10)]],
        "spin": [[coil(62, 330, .75, 0), cut(b("3442"), .03, .4, -14, .5)]],
        "rack": [[cut(ak, 2.24, .16, -2, .5), cut(b("1539"), 2.24, .24, 0, .7), thump(88, .03, -12)], [cut(ak, 4.6, .16, -2, .5), cut(b("1539"), 2.24, .24, 0, .66), thump(84, .03, -12)]],
        "home": [[cut(b("3062"), .0, .4, 0, .85), cut(lt, 19.93, .3, -3, .55, tail=.16), cut(b("1540"), 1.29, .16, -2, .62), thump(68, .055, -8)], [cut(b("3061"), .0, .4, 0, .85), cut(lt, 21.0, .3, -3, .55, tail=.16), cut(b("1540"), 1.29, .16, -2, .58), thump(65, .055, -8)]],
        "end": [[cut(lt, 25.2, .22, 0, .55, lp=900), cut(b("1539"), .3, .24, -4, .8, .07)], [cut(lt, 12.17, .18, 0, .55, lp=900), cut(b("1539"), .16, .24, -4, .8, .07)]],
        "draw": [[swing(1, .5, -1, .6), cut(b("1539"), .16, .5, 0, .72, .04), thump(72, .05, -11, .24)], [swing(0, .5, -1, .6), cut(b("1539"), 1.0, .4, -1, .6, .1), thump(70, .05, -11, .24)]],
        "holster": [[cloth(2, .46, -3, .6, lp=2600), cut(b("1539"), .3, .4, 0, .7, .06)]],
        "aim": [[cloth(7, .16, -2, .65, lp=2600), cut(b("1540"), 2.2, .08, 0, .8, .03)], [cloth(0, .16, -2, .65, lp=2600), cut(b("1540"), .2, .08, 0, .8, .04)]],
        "lower": [[cloth(3, .16, 0, .6, lp=2600), cut(b("1540"), .2, .08, -3, .7, .03)]],
        "dry": [[cut(b("3063"), .0, .08, 0, .9), cut(b("3442"), .03, .08, -5, .8, .01)], [cut(b("3063"), .0, .08, 0, .85), cut(b("3442"), .2, .08, -5, .8, .01)]],
    }

    # LEVER: its action keeps the recording in hound.ogg; these are the hands around it.
    guns["lever"] = {
        "start": [[cloth(6, .28, 0, .95), cut(b("1267"), .2, .12, -6, 1.3, .08, lp=2200)], [cloth(1, .28, 0, .95), cut(b("1267"), 4.42, .12, -6, 1.3, .08, lp=2200)]],
        "round": [[cut(tube, .57, .1, 0, 1), cloth(2, .09, -7, 1.1)], [cut(tube, 1.86, .1, 0, 1), cloth(4, .09, -7, 1.1)], [cut(tube, 3.17, .1, 0, 1), cloth(0, .09, -7, 1.1)]],
        "draw": [[cloth(3, .26, -3), cut(w73, 5.53, .16, 0, .95, .05), cut(b("1267"), 1.95, .14, -3, 1.3, .06, lp=2200)], [cloth(5, .26, -3), cut(w73, 9.52, .11, 0, .95, .07), cut(b("1267"), 6.42, .14, -3, 1.3, .06, lp=2200)]],
        "holster": [[cloth(7, .3, 0, .9), cut(b("1267"), .2, .14, -3, 1.2, .1, lp=2000)]],
        "aim": [[cloth(2, .11, 0), cut(b("1267"), .2, .05, -6, 1.6, .03, lp=2600)], [cloth(6, .11, 0), cut(b("1267"), 4.42, .05, -6, 1.6, .03, lp=2600)]],
        "lower": [[cloth(1, .11, 0, .95), cut(b("1267"), 4.42, .05, -5, 1.5, .03, lp=2400)]],
        "dry": [[cut(w73, .64, .06, 0)], [cut(w73, 4.91, .06, 0, .97)]],
    }

    # REVOLVER: likewise; the thumb latch, the empty drum hitting the floor, a new one from the belt.
    guns["revolver"] = {
        "start": [[cloth(5, .2, 0, 1.05), cut(saa, 3.63, .07, -4, 1, .06, hp=600)], [cloth(0, .2, 0, 1.05), cut(saa, 7.13, .1, -4, 1, .06, hp=600)]],
        "grip": [[cut(saa, 19.79, .05, 0, .9)], [cut(saa, 27.76, .05, 0, .9)]],
        "drop": [[cut(b("1370"), .06, .3, 0, .5, lp=5000), cut(lt, 25.2, .16, 0, .9, lp=1500)], [cut(b("1367"), .07, .34, 0, .5, lp=5000), cut(lt, 47.27, .16, 0, .9, lp=1500)]],
        "stow": [[cut(hide, 7.26, .24, 0), cloth(3, .24, -4)], [cut(hide, 4.34, .24, 0), cloth(7, .24, -4)]],
        "knock": [[cut(saa, 48.375, .06, 0, .85), thump(300, .01, -8)], [cut(saa, 50.83, .1, 0, .85), thump(290, .01, -8)]],
        "end": [[cut(saa, 72.29, .13, 0, .95), cloth(2, .12, -5, 1.05)], [cut(saa, 74.69, .13, 0, .95), cloth(6, .12, -5, 1.05)]],
        "draw": [[cut(hide, 4.34, .22, -2, 1.05), cut(saa, 73.33, .2, 0, .95, .05)], [cut(hide, 7.26, .22, -2, 1.05), cut(saa, 76.5, .2, 0, .95, .05)]],
        "holster": [[cut(hide, 7.26, .26, 0, .9), cloth(4, .22, -3), cut(saa, 3.63, .07, -8, .9, .16, hp=600)]],
        "aim": [[cloth(1, .08, 0, 1.15), cut(saa, 9.05, .03, -5, 1, .02, hp=700)], [cloth(5, .08, 0, 1.15), cut(saa, 7.81, .04, -5, 1, .02, hp=700)]],
        "lower": [[cloth(0, .08, 0, 1.1), cut(saa, 7.81, .04, -4, .95, .02, hp=700)]],
        "dry": [[cut(saa, 32.61, .05, 0, .95)], [cut(saa, 21.1, .06, 0, .92)]],
    }
    return guns


def window_db(x, seconds=0.05):
    """Loudness over the loudest `seconds`."""
    n = int(seconds * SR)
    power = np.concatenate([[0], np.cumsum(np.concatenate([x, np.zeros(n)]) ** 2)])
    return 10 * np.log10((power[n:] - power[:-n]).max() / n + 1e-12)


def render(gun, cue, layers, take=0):
    voice, near = VOICES[gun], CLOSE.get(gun)
    if near:
        layers = layers + close(gun, cue, take)
    out = np.zeros(max(int(at * SR) + len(x) for at, x in layers) + int(0.02 * SR))
    for at, x in layers:
        start = int(at * SR)
        if cue in HITS and not start:  # the contact itself is on the frame, not the scrape before it
            x = fades(x[max(0, int(np.argmax(np.abs(x) > np.abs(x).max() * 0.6)) - int(0.003 * SR)):], 0.001, 0)
        out[start:start + len(x)] += x
    soft = cue in ("start", "stow", "fresh", "holster", "aim", "lower", "spin")
    if not soft:  # hits set the gun's body ringing
        low, high, count, decay = voice["body"]
        fixed, take = np.random.default_rng(sum(map(ord, gun))), np.random.default_rng(len(out))
        t = np.arange(int(decay * 6 * SR)) / SR
        impulse = np.zeros(len(t))
        for k in range(count):  # uneven modes, the same for the gun, struck a little differently each time
            f = low * (high / low) ** ((k + fixed.uniform(-0.35, 0.35)) / (count - 1)) * take.uniform(0.985, 1.015)
            impulse += take.uniform(0.5, 1) * np.sin(2 * np.pi * f * t) * np.exp(-t / decay * (f / low) ** 0.4)
        n = 1 << int(np.ceil(np.log2(len(out) + len(impulse))))
        body = np.fft.irfft(np.fft.rfft(out, n) * np.fft.rfft(impulse, n), n)[:len(out) + len(impulse) // 2]
        out = np.pad(out, (0, len(body) - len(out)))
        out = out + body / max(1e-9, np.abs(body).max()) * np.abs(out).max() * voice["wet"]
    stages = [biquad("hp", voice["hp"] * (.75 if near else 1)), biquad("lp", min(18000, voice["lp"] * 1.35) if near else voice["lp"])]
    stages += [biquad("peak", f, q, g) for f, g, q in voice["tone"]]
    out = filtered(out, stages)
    if near:
        out = toward(out, near["balance"], .7)
    drive = voice["drive"]
    out = np.tanh(out / np.abs(out).max() * drive) / np.tanh(drive)
    # to the cue's loudness, its peak held under the ceiling by a second, gentler bend
    want = LOUDNESS[cue] + voice["level"] + (LIFT.get(cue, 3) if near else 0)
    for _ in range(4):
        out *= db(want - window_db(out))
        peak = np.abs(out).max()
        if peak > PEAK:
            knee = PEAK * 0.6
            over = np.abs(out) > knee
            out[over] = np.sign(out[over]) * (knee + (PEAK - knee) * np.tanh((np.abs(out[over]) - knee) / (PEAK - knee)))
    # start on the attack, stop where it has died away
    peak = np.abs(out).max()
    first = int(np.argmax(np.abs(out) > peak * 0.05))
    level = np.sqrt(np.convolve(out ** 2, np.ones(240) / 240, "same"))
    last = len(out) - int(np.argmax(level[::-1] > peak * 0.004))
    out = out[max(0, first - int(0.0015 * SR)):last]
    return fades(out, 0.0008, min(0.03, len(out) / SR * 0.3))


def main():
    import aud
    folder, *rest = sys.argv[sys.argv.index("--") + 1:]
    missing = [f"{name}  {page}" for name, page in SOURCES.items() if not os.path.exists(os.path.join(folder, name))]
    if missing:
        sys.exit("missing recordings:\n" + "\n".join(missing))
    for name in SOURCES:
        sources[name] = load(name, folder)

    gap = np.zeros(int(0.04 * SR))
    pieces, table, offset, clips = [gap], {}, len(gap), {}
    for gun, sounds in cues().items():
        for cue, variants in sounds.items():
            row = table.setdefault(gun, {}).setdefault(cue, [])
            for layers in variants:
                clip = render(gun, cue, layers, len(row))
                clips[f"{gun}.{cue}.{len(row)}"] = clip
                row.append([round(offset / SR, 4), round(len(clip) / SR, 4)])
                pieces += [clip, gap]
                offset += len(clip) + len(gap)
    sprite = np.concatenate(pieces).astype(np.float32)

    ogg = os.path.join(ROOT, "public/audio/handling.ogg")
    sound = aud.Sound.buffer(sprite.reshape(-1, 1), SR)
    sound.write(ogg, SR, 1, aud.FORMAT_FLOAT32, aud.CONTAINER_OGG, aud.CODEC_VORBIS, 56000, 4096)
    lines = [f"  {gun}: {{\n" + "".join(f"    {cue}: {json.dumps(row)},\n" for cue, row in sounds.items()) + "  }," for gun, sounds in table.items()]
    with open(os.path.join(ROOT, "src/audio/handling-cuts.js"), "w") as file:
        file.write("// Generated by scripts/build-handling-sounds.py. Do not edit by hand.\n"
                   "// gun -> cue -> its variants in public/audio/handling.ogg: [offset, seconds].\n"
                   f"export const HANDLING_SECONDS = {len(sprite) / SR:.4f};\n"
                   "export const HANDLING_CUTS = {\n" + "\n".join(lines) + "\n};\n")
    print(f"{ogg}: {len(sprite) / SR:.1f} s, {os.path.getsize(ogg) / 1024:.0f} KB, {len(clips)} clips")
    if rest:
        np.savez(os.path.join(rest[0], "clips.npz"), **clips)


if __name__ == "__main__":
    main()
