// WP3 demo mode: stage unlocking is a pure function of (stageId, demoMode).
import { describe, expect, it } from 'vitest';
import { DEMO_MAX_STAGE, isDemoMode, isStageUnlocked } from '../src/config/demo';

describe('demo mode stage locks', () => {
  it('DEMO_MAX_STAGE is 2', () => {
    expect(DEMO_MAX_STAGE).toBe(2);
  });
  it('demo mode unlocks Stages 1-2 only', () => {
    expect(isStageUnlocked(1, true)).toBe(true);
    expect(isStageUnlocked(2, true)).toBe(true);
    for (const id of [3, 4, 5, 6]) expect(isStageUnlocked(id, true)).toBe(false);
  });
  it('full mode unlocks all 6 stages (and Boss Rush range)', () => {
    for (const id of [1, 2, 3, 4, 5, 6]) expect(isStageUnlocked(id, false)).toBe(true);
  });
  it('isDemoMode() is false unless VITE_DEMO_MODE=1 was set at build time', () => {
    expect(isDemoMode()).toBe(false);
  });
});
