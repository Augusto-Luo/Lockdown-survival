// One clock for the local viewmodel, mechanical cues and ammunition transfers.
// Switching away pauses an unfinished stroke. A fresh trigger cannot skip it.
function smooth(value) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}
const rise = (t, a, b) => smooth((t - a) / (b - a));
const wave = (t, a, b, c, d) => rise(t, a, b) * (1 - rise(t, c, d));
const step = 2 * Math.PI / 7;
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
      eject(1);
      cue("open");
    }
    if (before < 0.366 && action.t >= 0.366) cue("close");
  }
  if (action.t + 1e-7 >= 60 / slot.def.rpm) slot.stroke = null;
}

export function advanceHoundReload(slot, reload, dt, stop, take, cue, eject) {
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
    if (crossed(0.75)) {
      eject(slot.spent);
      slot.spent = 0;
      cue("eject");
    }
    if (crossed(1.92)) {
      slot.ammo += take(slot.def.magSize - slot.ammo);
      cue("insert");
    }
    if (crossed(2.54)) cue("close");
  }
  return reload.t + 1e-7 >= reload.T;
}

export function poseHound(slot, reload) {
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
    return { weight, stroke, kick: wave(shot, 0, 0.052, 0.058, 0.175) };
  }
  const open = wave(t, 0.31, 0.53, 2.34, 2.55);
  const seat = wave(t, 1.35, 1.92, 2.04, 2.33);
  const palm = wave(t, 0.07, 0.46, 0.7, 1.05) + seat + wave(t, 2.19, 2.39, 2.52, 2.78);
  const away = wave(t, 0.67, 1.05, 2.03, 2.39);
  armL.position.x -= 0.056 * palm + 0.11 * away * (1 - seat);
  armL.position.y += 0.09 * palm - 0.21 * away * (1 - seat);
  armL.position.z += 0.16 * away * (1 - seat);
  if (model.rotor) {
    model.yoke.scale.x = .25 + .75 * open;
    model.yoke.position.x = -.041 * open;
    model.rotor.position.x = -0.085 * open;
    model.rotor.position.y = 0.09 - 0.006 * open;
    model.rotor.rotation.z = step * (slot.turns - (1 - rise(shot, 0.062, 0.32)));
    model.rounds.forEach((shell, i) => {
      shell.visible = i < slot.ammo + slot.spent || (seat > 0 && i < slot.ammo + reload.shells && t < 1.92);
      shell.position.z = 0.038 + (i < slot.ammo ? 0 : t < 1 ? rise(t, 0.64, 0.75) * 0.036 : (1 - seat) * 0.14);
    });
  }
  return { weight, stroke: 0, kick: wave(shot, 0, 0.054, 0.07, 0.31) };
}
