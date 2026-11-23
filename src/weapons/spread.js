// Angular cone half-widths in radians. ADS retains the original weapon tuning.
export const HIP_SPREAD = Object.freeze({
  base: 0.035,
  movement: 0.03,
  bloom: 0.01625,
  airborne: 0.055,
  crouchReduction: 0.005,
});

const ORIGINAL = Object.freeze({
  base: 0.0125,
  movement: 0.013,
  bloom: 0.0065,
  airborne: 0.022,
  crouchReduction: 0.002,
});
const ADS = Object.freeze({ base: 0.0012, movement: 0.004, bloom: 0.0022 });
const mix = (from, to, t) => from + (to - from) * t;
const clamp01 = (value) => Math.max(0, Math.min(1, value));

export function createSpreadState() {
  return { base: ORIGINAL.base, hipBonus: HIP_SPREAD.base - ORIGINAL.base };
}

export function resetSpreadState(state) {
  state.base = ORIGINAL.base;
  state.hipBonus = HIP_SPREAD.base - ORIGINAL.base;
}

/** Smooth bloom/movement, while the continuous ADS blend removes all added hip spread. */
export function updateSpread(state, player, bloom, ads, seconds) {
  const aim = clamp01(ads),
    movement = clamp01((player.speed || 0) / 6);
  const airborne = player.onGround === false ? 1 : 0;
  const crouch = player.crouching ? 1 : 0;
  const originalTarget =
    mix(ORIGINAL.base, ADS.base, aim) +
    movement * mix(ORIGINAL.movement, ADS.movement, aim) +
    bloom * mix(ORIGINAL.bloom, ADS.bloom, aim) +
    airborne * ORIGINAL.airborne -
    crouch * ORIGINAL.crouchReduction * (1 - aim);
  const bonusTarget =
    HIP_SPREAD.base -
    ORIGINAL.base +
    movement * (HIP_SPREAD.movement - ORIGINAL.movement) +
    bloom * (HIP_SPREAD.bloom - ORIGINAL.bloom) +
    airborne * (HIP_SPREAD.airborne - ORIGINAL.airborne) -
    crouch * (HIP_SPREAD.crouchReduction - ORIGINAL.crouchReduction);
  const weight = 1 - Math.exp(-18 * Math.max(0, seconds));
  state.base += (originalTarget - state.base) * weight;
  state.hipBonus += (bonusTarget - state.hipBonus) * weight;
  // Separating the added cone preserves the old ADS damping and accuracy,
  // even on the exact frame ADS reaches 1 after a wide hip-fire burst.
  return state.base + state.hipBonus * (1 - aim);
}

/** Uniform projected-disk sampling; this direction is used by combat, not just HUD. */
export function sampleShotDirection(out, spread, random, cameraQuaternion) {
  const angle = random() * Math.PI * 2;
  const radius = Math.tan(spread) * Math.sqrt(random());
  return out
    .set(Math.cos(angle) * radius, Math.sin(angle) * radius, -1)
    .normalize()
    .applyQuaternion(cameraQuaternion);
}
