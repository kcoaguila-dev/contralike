// Simulation constants. FIXED_DT is the contract: sim always steps at 60 Hz.
export const FIXED_DT = 1 / 60;
export const FIXED_MS = 1000 / 60;
export const MAX_FRAME_SPIKE_MS = 250; // clamp: never simulate more than this per frame
export const PROJECTILE_POOL_SIZE = 512;
export const PARTICLE_POOL_SIZE = 256; // render-side pool mirrors this size
export const TICKS_PER_MS = 60 / 1000;

export function msToTicks(ms: number): number {
  return Math.max(1, Math.round(ms * TICKS_PER_MS));
}
