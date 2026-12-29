// node tests/pvp-ttk.mjs > docs/hound-ttk-proposal.csv
// Ideal aimed fire, first hit at t=0. Same wire rounding and vest absorption
// as the victim's page. A burst pauses only after its last shot.
import { pathToFileURL } from "node:url";
import { ARSENAL } from "../src/weapons/arsenal.js";
import { bountyWeapon, damageAtRange, pvpDamage } from "../src/weapons/damage.js";
import { createArmorState, equipVest, absorbDamage } from "../src/raid/armor.js";
import { round2 } from "../src/net/sync.js";

export function duel(gun, { distance = 12, hp = 100, vest = "vest_1", part = "body", original = false } = {}) {
  const armor = createArmorState();
  equipVest(armor, vest);
  const damage = round2(original
    ? damageAtRange(gun, distance) * (part === "weak" ? gun.headshot : 1)
    : pvpDamage(gun, distance, part));
  let seconds = 0;
  if (distance <= gun.range) {
    for (let shot = 1; shot <= gun.magSize + gun.reserve; shot++) {
      for (let i = 0; i < (gun.pellets || 1); i++) {
        hp -= absorbDamage(armor, damage);
        if (hp <= 0) return { shots: shot, seconds };
      }
      const gap = gun.burst && shot % gun.burst === 0 ? gun.burstCooldown : 60 / gun.rpm;
      seconds += shot % gun.magSize === 0 ? Math.max(gun.reloadEmptyT, gap) : gap;
    }
  }
  return { shots: Infinity, seconds: Infinity };
}

// Bounty before the longer PvP TTK pass (8a12627). Range curves are unchanged.
// Reuse the simulator's raw damage mode so both columns follow the same armour rules.
const previous = {
  lever: [54, 108], revolver: [39, 74], m77: [13.2, 26.4, 640],
  bully: [9.1, 15], magnum: [35, 46], twin_tap: [28, 49], b33: [18, 34],
  wstr: [13.25, 16, 190], longshot: [87, 216], zeus: [110, 170],
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log("weapon,meters,hp,armor,part,old_shots,old_seconds,new_shots,new_seconds");
  for (const gun of ARSENAL) for (const distance of [12, 30, 60]) for (const hp of [100, 118])
    for (const vest of [null, "vest_1", "vest_2", "vest_3"]) for (const part of ["body", "weak"]) {
      const target = { distance, hp, vest, part };
      const [damage, head, rpm = gun.rpm] = previous[gun.id];
      const before = duel({ ...gun, damage, headshot: head / damage, rpm }, { ...target, original: true });
      const after = duel(bountyWeapon(gun), target);
      console.log([gun.id, distance, hp, vest || "none", part, before.shots, before.seconds.toFixed(3),
        after.shots, after.seconds.toFixed(3)].join(","));
    }
}
