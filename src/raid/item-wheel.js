// Key 4. A tap uses the chosen supply. Holding it opens a wheel: the mouse points at a sector,
// letting go of the key keeps what it points at as the chosen supply and uses nothing, and the
// next tap uses that. Pure: the raid flow feeds it the key, the mouse travel and what the pack
// holds, and draws what it says.

// Clockwise from straight up.
export const WHEEL_ITEMS = ["bandage", "medkit", "armor_kit", "ammo_pack"];
// hold: seconds the key is down before the wheel opens (a shorter press is a tap). dead: pixels
// from the centre before a sector is picked. reach: how far the pointer can travel. scale: look
// units to pixels (src/input/input.js turns a mouse pixel into 0.0021 of look at sensitivity 1).
export const WHEEL_TUNE = { hold: 0.22, dead: 30, reach: 110, scale: 1 / 0.0021 };

// The sector a pointer offset falls in (screen y grows downwards), or -1 inside the dead zone.
export function wheelSector(x, y, count, dead = WHEEL_TUNE.dead) {
  if (!(count > 0) || Math.hypot(x, y) < dead) return -1;
  const step = (Math.PI * 2) / count;
  return ((Math.round(Math.atan2(x, -y) / step) % count) + count) % count;
}

export function createItemWheel({ items = WHEEL_ITEMS, tune = WHEEL_TUNE } = {}) {
  let selected = items[0], chosen = false, open = false, armed = false, was = false;
  let held = 0, x = 0, y = 0, hover = -1;

  // Until the player picks one, the chosen supply follows what the pack holds.
  function settle(counts) {
    if (!chosen && !(counts[selected] > 0)) selected = items.find((id) => counts[id] > 0) || selected;
  }

  return {
    items,
    get selected() { return selected; },
    get open() { return open; },
    get hover() { return hover < 0 ? null : items[hover]; },
    get pointer() { return { x, y }; },
    // down: the key is held. dx, dy: this frame's look travel. counts: id -> carried.
    // allow: false while the key cannot mean this (a panel is open, the player is down).
    // Returns any of { use: id } (a tap), { opened }, { closed }, { picked: id }, { missing: id }.
    update(dt, { down = false, dx = 0, dy = 0, counts = {}, allow = true } = {}) {
      const out = {};
      settle(counts);
      if (!allow) {
        if (open) out.closed = true;
        open = armed = false;
        was = down;
        return out;
      }
      if (down && !was) {
        armed = true;
        held = 0;
      }
      if (down && armed) {
        held += Math.max(0, dt);
        if (!open && held >= tune.hold) {
          open = out.opened = true;
          x = y = 0;
          hover = -1;
        } else if (open) {
          x += dx * tune.scale;
          y += dy * tune.scale;
          const far = Math.hypot(x, y);
          if (far > tune.reach) {
            x *= tune.reach / far;
            y *= tune.reach / far;
          }
          hover = wheelSector(x, y, items.length, tune.dead);
        }
      }
      if (!down && was && armed) {
        armed = false;
        if (!open) out.use = selected;
        else {
          open = false;
          out.closed = true;
          const id = items[hover];
          if (id && counts[id] > 0) {
            selected = out.picked = id;
            chosen = true;
          } else if (id) out.missing = id;
        }
      }
      was = down;
      return out;
    },
    reset() {
      selected = items[0];
      chosen = open = armed = was = false;
      held = x = y = 0;
      hover = -1;
    },
  };
}
