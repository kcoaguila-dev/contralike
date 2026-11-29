// Regression (Kazuo's screenshot, Stage 2 co-op): with P1 DOWN and P2 OUT
// the run kept simulating until the bleed-out timer expired, because the
// game-over check required nobody to be downed. When no player is active,
// nobody can revive or reach a checkpoint — the run must end at once.
import { describe, expect, it } from 'vitest';
import { createWorld, step } from '../src/sim/sim';
import { NEUTRAL_INPUT } from '../src/sim/types';

function down(p: { locomotion: unknown }): void {
  (p as { locomotion: { kind: 'downed'; ticksLeft: number } }).locomotion = { kind: 'downed', ticksLeft: 600 };
}

describe('co-op all-downed game over', () => {
  it('ends the run immediately when every player is downed', () => {
    const w = createWorld({ stageId: 2, playerCount: 2, mode: 'standard' });
    w.graceTicks = 0;
    down(w.players[0]!);
    down(w.players[1]!);
    step(w, [NEUTRAL_INPUT, NEUTRAL_INPUT]);
    expect(w.gameOver).toBe(true);
  });

  it('ends the run when one player is downed and the other is fully out', () => {
    const w = createWorld({ stageId: 2, playerCount: 2, mode: 'standard' });
    w.graceTicks = 0;
    down(w.players[0]!);
    w.players[1]!.alive = false;
    step(w, [NEUTRAL_INPUT, NEUTRAL_INPUT]);
    expect(w.gameOver).toBe(true);
  });

  it('does NOT end while a teammate is still active', () => {
    const w = createWorld({ stageId: 2, playerCount: 2, mode: 'standard' });
    w.graceTicks = 0;
    down(w.players[0]!);
    for (let i = 0; i < 120; i++) step(w, [NEUTRAL_INPUT, NEUTRAL_INPUT]);
    expect(w.gameOver).toBe(false);
  });
});
