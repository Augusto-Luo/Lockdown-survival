import { Euler, Quaternion } from "../vendor/three-r180.js";

// One clock for the local viewmodel, mechanical cues and ammunition transfers.
// Switching away pauses an unfinished stroke. A fresh trigger cannot skip it.
function smooth(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}
const rise = (t, a, b) => smooth((t - a) / (b - a));
const wave = (t, a, b, c, d) => rise(t, a, b) * (1 - rise(t, c, d));
const release = 0.75, discarded = 1.13, pickup = 1.26, seatedAt = 1.92;
const feedTrip = (t, seated) => rise(t, 0.12, 0.39) + (seated ? 1 - rise(t, 0, 0.12) : 0);

export function beginHoundReload(slot, count, speed) {
  const tube = slot.def.id === "lever";
  return {
    empty: !slot.ammo, t: 0, shells: count, seated: 0, speed,
    T: speed * (tube ? 0.59 + count * 0.43 : slot.def.reloadT),
  };
}

export function moveAction(slot, dt, cue, eject) {
  const action = slot.stroke;
  if (!action) return;
  const before = action.t;
  action.t += dt;
  if (slot.def.id === "lever") {
    if (before < 0.14 && action.t >= 0.14) {
      eject();
      cue("open");
    }
    if (before < 0.366 && action.t >= 0.366) cue("close");
  }
  if (action.t + 1e-7 >= 60 / slot.def.rpm) slot.stroke = null;
}

export function advanceHoundReload(slot, reload, dt, stop, take, cue) {
  const prev = reload.t / reload.speed;
  reload.t += dt;
  const t = reload.t / reload.speed;
  const crossed = key => prev < key && t >= key;
  if (slot.def.id === "lever") {
    if (!reload.closing) {
      while (reload.seated < reload.shells && t >= 0.30 + 0.43 * (reload.seated + 1) - 1e-7) {
        const n = take(1);
        if (!n) { stop = true; break; }
        slot.ammo += n;
        reload.seated++;
        cue("insert");
      }
      if (reload.seated === reload.shells || (stop && (slot.ammo || t >= 0.73))) {
        // Start the return at the current hand position, even on a mid-feed cancel.
        reload.closing = true;
        reload.closingReach = rise(t, 0.08, 0.28);
        reload.closingTrip = feedTrip(t - .30 - .43 * reload.seated, reload.seated);
        reload.T = Math.min(reload.T, reload.t + 0.29 * reload.speed);
      }
    }
    if (crossed(reload.T / reload.speed - 0.155)) cue("close");
  } else {
    if (crossed(0.51)) cue("open");
    if (crossed(release)) cue("eject");
    if (crossed(seatedAt)) {
      slot.ammo += take(slot.def.magSize - slot.ammo);
      cue("insert");
    }
    if (crossed(2.54)) cue("close");
  }
  return reload.t + 1e-7 >= reload.T;
}

// Only the upswing skips in-betweens. Keep the return, lever cycle and
// input on continuous clocks, including when the player swaps guns.
export function muzzleKick(time, pulse) {
  if (time < .016) return .34;
  if (time < .032) return .82;
  return 1 - rise(time, pulse.hold, pulse.muzzleEnd);
}

export function poseHound(slot, reload, hipRotation) {
  const { armR, armL, model } = slot;
  const shot = slot.stroke?.t ?? 1;
  const t = reload ? reload.t / reload.speed : 0;
  const end = reload ? reload.T / reload.speed : 0;
  const weight = wave(t, 0, 0.29, end - 0.28, end);
  armR.position.set(0, -0.03, 0);
  armL.position.fromArray(model.anchors.fore);
  if (slot.def.id === "lever") {
    const stroke = wave(shot, 0.055, 0.22, 0.244, 0.408);
    armR.position.y -= stroke * 0.102;
    armR.position.z -= stroke * 0.083;
    const feed = t - 0.3 - (reload?.seated || 0) * 0.43;
    // The right palm comes up to the port, seats a round, then drops for the next.
    const reach = reload?.closing ? weight * reload.closingReach : rise(t, 0.08, 0.28);
    const trip = reload?.closing ? reload.closingTrip : feedTrip(feed, reload?.seated);
    armR.position.x += reach * (0.13 - 0.083 * trip);
    armR.position.y += reach * (-0.18 + 0.26 * trip);
    armR.position.z += reach * (0.04 - 0.145 * trip);
    if (model.cartridge) {
      model.cartridge.visible = !!reload && !reload.closing && feed > 0.1;
      model.cartridge.position.copy(armR.position);
      model.cartridge.position.x -= 0.022;
      model.cartridge.position.y += 0.009;
    }
    // Working the lever the fingers ride inside its loop; at the gate they hold a round.
    return { weight, stroke, hands: { right: reach > 0 ? ["grip", "round", reach] : ["grip", "loose", stroke * 0.35], left: ["fore", "fore", 1] } };
  }
  armR.position.set(.008, .032, .014);
  const unlock = wave(t, .06, .39, .54, .76);
  const catchDrum = wave(t, 1.05, pickup, 2.04, 2.34);
  const reach = wave(t, .54, .89, pickup, 1.79);
  const withdraw = wave(t, 2.07, 2.34, 2.44, 2.78);
  const hand = armL.position;
  hand.x -= .038 * unlock + .22 * reach + .19 * withdraw;
  hand.y += .095 * unlock - .135 * reach - .095 * withdraw;
  hand.z -= .044 * unlock + .12 * reach + .075 * withdraw;

  // Reuse the sealed assembly only after the discarded one has left the
  // viewport. The incoming drum and support palm travel together to the latch.
  const pose = drumPose(t);
  const lift = 1 - rise(t, pickup, 1.79);
  const push = 1 - rise(t, 1.77, seatedAt);
  const dx = -.106 * push - .18 * lift;
  const dy = -.61 * lift;
  const dz = -.11 * lift;
  if (model.drum) {
    const { drum } = model;
    drum.visible = t < discarded || t >= pickup;
    drum.quaternion.identity();
    if (t > release && t < discarded) {
      dropDrum(drum, t - release, pose, hipRotation);
    } else if (t >= pickup) drum.position.set(dx, dy, dz);
    else drum.position.set(0, 0, 0);
  }
  hand.x += (dx - .058 - hand.x) * catchDrum;
  hand.y += (dy + .081 - hand.y) * catchDrum;
  hand.z += (dz - .09 - hand.z) * catchDrum;
  const away = Math.max(unlock, reach, withdraw);
  return {
    weight, stroke: 0, pose,
    hands: { right: ["grip", "grip", 0], left: catchDrum > 0 ? ["open", "drum", catchDrum] : ["fore", "loose", away] },
  };
}

// Seconds, grip translation (metres), then pitch / yaw / roll (radians).
// Unlock, snap left, lift the empty frame, press home, lock and reacquire.
const drumKeys = [
  [0,     0,      0,      0,     0,     0,     0],
  [.5,   -.018,  -.016,   .066, -.04,   .1,   -.35],
  [.71,   .018,  -.032,   .088, -.028,  .09,  -.48],
  [.95,  -.007,  -.018,   .086, -.01,   .42,   .89],
  [1.33,  .063,   .006,   .096,  .55,   .28,  -.19],
  [1.77,  .053,   .01,    .1,    .54,   .33,  -.22],
  [1.93,  .067,  -.007,   .088,  .5,    .32,  -.38],
  [2.19,  .041,   .002,   .087,  .56,   .41,  -.22],
  [2.43,  .006,  -.023,   .084,  .16,   .29,   .38],
  [2.55,  .025,  -.015,   .054,  .08,   .04,  -.24],
  [2.85,  0,      0,      0,     0,     0,     0],
];
function drumPose(t) {
  if (t <= 0 || t >= drumKeys.at(-1)[0]) return drumKeys[0];
  const i = drumKeys.findIndex(key => key[0] >= t);
  const a = drumKeys[i - 1], b = drumKeys[i];
  const mix = rise(t, a[0], b[0]);
  return a.map((v, j) => v + mix * (b[j] - v));
}

// Freeze the release orientation in view space. Undo the continuing wrist
// flick so it cannot spin the loose drum or pull it back up with the gun.
const atRelease = drumPose(release);
const angles = new Euler(), inverse = new Quaternion();
function wrist(key, base) {
  return angles.set(base[0] + key[4], base[1] + key[5], base[2] + key[6], "YXZ");
}
function dropDrum(drum, dt, pose, base) {
  inverse.setFromEuler(wrist(pose, base)).invert();
  drum.quaternion.setFromEuler(wrist(atRelease, base)).premultiply(inverse);
  drum.position.set(
    atRelease[1] - pose[1] - 2.4 * dt,
    atRelease[2] - pose[2] + (.32 - 4.9 * dt) * dt,
    atRelease[3] - pose[3] - .16 * dt,
  ).applyQuaternion(inverse);
}
