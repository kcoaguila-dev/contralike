// Deterministic seeded PRNG (mulberry32). Sim never calls Math.random().
export function nextRandom(state: { rngState: number }): number {
  let t = (state.rngState = (state.rngState + 0x6d2b79f5) | 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export function randRange(state: { rngState: number }, min: number, max: number): number {
  return min + nextRandom(state) * (max - min);
}
