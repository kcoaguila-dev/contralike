import { describe, expect, it } from 'vitest';
import { stepPlayerTurnFx, turnSquash, type PlayerRenderFx } from '../src/render/turnFx';

describe('Renderer turn-feel state (60 Hz fixed step)', () => {
  it('resets flipStartTick and lean safely when stage restarts (state.tick resets to 0)', () => {
    const fx: PlayerRenderFx = { prevFacing: -1, flipStartTick: 2400, dist: 500, lastX: 1200, lean: 0.05 };
    const dust = stepPlayerTurnFx(fx, 0, 80, 1, 0, 'idle', false);
    expect(dust).toHaveLength(0);
    expect(fx.flipStartTick).toBe(-99);
    expect(Math.abs(fx.lean)).toBeLessThan(0.01);
    expect(turnSquash(0 - fx.flipStartTick)).toEqual({ x: 1, y: 1 });
  });

  it('produces 3-tick squash, bounded back-lean, and 5 skid dust puffs on a running turn', () => {
    const fx: PlayerRenderFx = { prevFacing: 1, flipStartTick: -99, dist: 100, lastX: 200, lean: 0.05 };
    const dust = stepPlayerTurnFx(fx, 50, 198, -1, -2.7, 'run', false);
    expect(dust).toHaveLength(5);
    for (const d of dust) expect(d.vx).toBeGreaterThan(0);
    expect(fx.flipStartTick).toBe(50);
    expect(turnSquash(0)).toEqual({ x: 0.62, y: 1.12 });
    expect(turnSquash(1)).toEqual({ x: 0.85, y: 1.05 });
    expect(turnSquash(2)).toEqual({ x: 1.04, y: 0.98 });
    expect(turnSquash(3)).toEqual({ x: 1, y: 1 });
    expect(turnSquash(-10)).toEqual({ x: 1, y: 1 });
    expect(Math.abs(fx.lean)).toBeLessThan(0.2);
  });
});
