import { MACHINES } from "./enemy-sounds.js";

// Hunters use some of the same difficulty profiles, but keep their own human
// voices. In particular, a friendly breacher must never announce a heavy.
export function machineProfile(enemy) {
  return enemy?.human && !enemy.hunter ? MACHINES[enemy.archetype] : null;
}

export function createEnemyAudio({ play, listener, clock, enabled, on, player, duckCommand }) {
  let states = new WeakMap();
  let command = null, nextCommand = 0;
  // Pick one voice per phase per frame. A discovery must never suppress the
  // more time-critical wind-up, even if its long tail is still playing.
  const phases = {
    entry: { cooldown: 5, groupGap: .72 },
    lock: { cooldown: .36, groupGap: .17, until: 0 },
  };

  function stateFor(enemy) {
    let state = states.get(enemy);
    // The game's body pool recycles the very same object on later deployments.
    if (!state || state.id !== enemy.id) {
      state = { id: enemy.id, reload: false, entry: 0, lock: 0, step: 0 };
      states.set(enemy, state);
    }
    return state;
  }

  function distance(pos) {
    const dy = Math.abs(pos.y - listener.y);
    return dy > 9 ? Infinity : Math.hypot(pos.x - listener.x, dy * 1.45, pos.z - listener.z);
  }

  function sound(enemy, action, gain = 1, pos = enemy.pos) {
    const profile = machineProfile(enemy);
    if (!profile || !pos || !enabled() || enemy.absent || enemy.passive) return;
    const phase = phases[action];
    const radius = phase
      ? Math.max(profile.range + 22, (enemy.sightRange || 0) + 7, (enemy.fireRange || 0) + 7)
      : profile.range + (action === "step" || action === "reload" ? 6 : 22);
    const d = distance(pos);
    if (d >= radius) return;
    const now = clock(), state = stateFor(enemy);
    if (action === "step") {
      if (now < state.step) return;
      state.step = now + .12;
    }
    if (phase) {
      if (!enemy.alive || now < state[action]) return;
      state[action] = now + phase.cooldown;
      if (now < phase.until && profile.rank <= phase.rank) return;
      const score = profile.rank * 1000 - d;
      if (!phase.pending || score > phase.pending.score) {
        phase.pending = { enemy, id: enemy.id, score, rank: profile.rank };
      }
      return;
    }
    play(`mech_${enemy.archetype}_${action}`, {
      pos, gain: gain * Math.min(1, (radius - d) / 6),
      jitter: action === "step" ? .048 : .019,
    });
  }

  // Target selection in a raid already checks sight. Standalone scenarios
  // use the engage event, which can also fire for a noise investigation.
  on("enemy:spotted", ({ enemy }) => {
    if (enemy.hunt?.target === player()) sound(enemy, "entry");
  });
  on("enemy:alert", ({ enemy, noise }) => {
    if (enemy && !enemy.hunt && !noise) sound(enemy, "entry");
  });
  on("enemy:telegraph", ({ enemy }) => {
    if (enemy && (!enemy.hunt || enemy.hunt.target === player())) sound(enemy, "lock");
  });
  // Only the targeted guest receives this from the authority.
  on("enemy:threat", ({ enemy, action }) => {
    if (enemy?.remote && phases[action]) sound(enemy, action);
  });

  // Let the short double stroke / single heavy stroke identify the unit
  // first. Keep the pending call on game audio time, not a wall-clock timer.
  function updateCommand(now) {
    if (!command) return;
    const { enemy, id, at } = command;
    if (!enabled() || now > at + .6 || enemy.id !== id || !enemy.alive ||
        enemy.absent || enemy.passive || distance(enemy.pos) === Infinity ||
        (!enemy.remote && enemy.hunt && enemy.hunt.target !== player())) {
      command = null;
      return;
    }
    if (now < at || now < phases.lock.until + .06) return;
    command = null;
    nextCommand = now + 9;
    play("mech_command", { pos: enemy.pos, gain: 1, jitter: .012 });
  }

  function update(enemies) {
    for (const [action, phase] of Object.entries(phases)) {
      const call = phase.pending;
      if (!call) continue;
      phase.pending = null;
      const { enemy, id, rank } = call;
      if (!enabled() || !enemy.alive || enemy.id !== id || enemy.absent || enemy.passive) continue;
      phase.rank = rank;
      const now = clock();
      phase.until = now + phase.groupGap;
      if (action === "lock") duckCommand?.();
      if (action === "entry" && rank >= 3 && now >= nextCommand) {
        command = { enemy, id, at: now + .38 };
      }
      play(`mech_${enemy.archetype}_${action}`, { pos: enemy.pos, gain: 1, jitter: .012 });
    }
    if (command) updateCommand(clock());
    if (!enabled() || !enemies) return;
    for (const enemy of enemies) {
      if (!machineProfile(enemy) || !enemy.alive || enemy.absent || enemy.passive) continue;
      const state = stateFor(enemy);
      const reload = enemy.anim?.reload > 0;
      if (reload && !state.reload) sound(enemy, "reload", .86);
      state.reload = reload;
    }
  }

  function reset() {
    states = new WeakMap();
    command = null;
    nextCommand = 0;
    for (const phase of Object.values(phases)) {
      phase.pending = null;
      phase.until = 0;
    }
  }
  return { sound, update, reset };
}
