// Regression hunt for Kazuo's report: "enemies aren't making any
// damages" (TV playtest, Stage 1). Prove each enemy damage path can
// actually hurt a passive player.
import { describe, expect, it } from 'vitest';
import { createWorld, step } from '../src/sim/sim';
import { NEUTRAL_INPUT } from '../src/sim/types';
import type { WorldState } from '../src/sim/types';

function hits(w: WorldState): number {
  return w.events.filter((e) => e.type === 'PLAYER_HIT').length;
}

describe('enemy damage paths', () => {
  it('a turret shoots and hurts a player standing in the open', () => {
    const w = createWorld({ stageId: 1, playerCount: 1, mode: 'standard' });
    w.graceTicks = 0;
    const turret = w.enemies.find((e) => e.kind === 'turret');
    expect(turret).toBeTruthy();
    const p = w.players[0]!;
    p.pos.x = turret!.pos.x - 220; p.pos.y = turret!.pos.y + turret!.h - p.spriteH;
    p.invulnTicks = 0;
    w.camera.x = Math.max(0, turret!.pos.x - 480);
    let totalHits = 0;
    for (let i = 0; i < 900; i++) { step(w, [NEUTRAL_INPUT]); totalHits += hits(w); w.events.length = 0; p.invulnTicks = 0; }
    expect(totalHits).toBeGreaterThan(0);
  });

  it('a runner deals contact damage', () => {
    const w = createWorld({ stageId: 1, playerCount: 1, mode: 'standard' });
    w.graceTicks = 0;
    const runner = w.enemies.find((e) => e.kind === 'runner');
    expect(runner).toBeTruthy();
    const p = w.players[0]!;
    p.pos.x = runner!.pos.x; p.pos.y = runner!.pos.y; p.invulnTicks = 0;
    w.camera.x = Math.max(0, runner!.pos.x - 480);
    let totalHits = 0;
    for (let i = 0; i < 240; i++) { step(w, [NEUTRAL_INPUT]); totalHits += hits(w); w.events.length = 0; if (i % 60 === 0) { p.pos.x = runner!.pos.x; p.pos.y = runner!.pos.y; p.invulnTicks = 0; } }
    expect(totalHits).toBeGreaterThan(0);
  });

  it('a passive player walking right through Stage 1 takes damage', () => {
    const w = createWorld({ stageId: 1, playerCount: 1, mode: 'standard' });
    let totalHits = 0;
    const right = { ...NEUTRAL_INPUT, moveX: 1 as const };
    for (let i = 0; i < 3600 && w.players[0]!.alive; i++) {
      step(w, [right]);
      totalHits += hits(w);
      w.events.length = 0;
    }
    expect(totalHits).toBeGreaterThan(0);
  });
});

describe('stationary player vs approaching runner (plan WP0 regression)', () => {
  it('a runner approaching from the RIGHT reaches contact range and hurts a still player', () => {
    const w = createWorld({ stageId: 1, playerCount: 1, mode: 'standard' });
    w.graceTicks = 0;
    const runner = w.enemies.find((e) => e.kind === 'runner');
    expect(runner).toBeTruthy();
    w.enemies = w.enemies.filter((e) => e === runner); // isolate: no stray turret fire
    const p = w.players[0]!;
    p.pos.x = runner!.pos.x - 220; p.pos.y = runner!.pos.y + runner!.h - p.spriteH;
    p.invulnTicks = 0;
    w.camera.x = Math.max(0, p.pos.x - 100);
    const hp0 = p.hp;
    for (let i = 0; i < 600 && p.hp === hp0; i++) step(w, [NEUTRAL_INPUT]);
    expect(p.hp).toBeLessThan(hp0);
  });

  it('a runner approaching from the LEFT reaches contact range and hurts a still player', () => {
    const w = createWorld({ stageId: 1, playerCount: 1, mode: 'standard' });
    w.graceTicks = 0;
    const runner = w.enemies.find((e) => e.kind === 'runner');
    expect(runner).toBeTruthy();
    w.enemies = w.enemies.filter((e) => e === runner); // isolate: no stray turret fire
    const p = w.players[0]!;
    p.pos.x = runner!.pos.x + 220; p.pos.y = runner!.pos.y + runner!.h - p.spriteH;
    p.invulnTicks = 0;
    w.camera.x = Math.max(0, runner!.pos.x - 100);
    const hp0 = p.hp;
    for (let i = 0; i < 600 && p.hp === hp0; i++) step(w, [NEUTRAL_INPUT]);
    expect(p.hp).toBeLessThan(hp0);
  });
});
