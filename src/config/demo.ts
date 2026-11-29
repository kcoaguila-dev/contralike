// Demo-mode configuration (WP3): the itch.io public demo locks the
// campaign to Stages 1-2. The GitHub Pages build never sets
// VITE_DEMO_MODE, so the full 6-stage game is the default everywhere.
export const DEMO_MAX_STAGE = 2;

export function isDemoMode(): boolean {
  return import.meta.env.VITE_DEMO_MODE === '1';
}

/** Pure helper (unit-tested): a stage is playable when the build is a
 *  full build, or the stage is within the demo range. */
export function isStageUnlocked(stageId: number, demoMode: boolean): boolean {
  return !demoMode || stageId <= DEMO_MAX_STAGE;
}
