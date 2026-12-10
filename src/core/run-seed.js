export function resolveRunSeed(params = {}, cryptoSource = globalThis.crypto, now = Date.now) {
  const seed = Number(params.seed);
  if (params.seed !== undefined && params.seed !== "" && Number.isFinite(seed)) return seed;
  if (cryptoSource?.getRandomValues) return cryptoSource.getRandomValues(new Uint32Array(1))[0];
  return now() >>> 0;
}
