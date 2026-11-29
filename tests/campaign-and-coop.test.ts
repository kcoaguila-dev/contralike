import { describe, expect, it } from 'vitest';
import { STAGES } from '../src/data/stages';
import { TUNING } from '../src/data/tuning';
import { damagePlayer } from '../src/sim/player';
import { createWorld, step } from '../src/sim/sim';
import { NEUTRAL_INPUT } from '../src/sim/types';

describe('6-stage campaign & 1-4P local co-op', () => {
  it('loads all 6 handcrafted stages with distinct themes and bosses', () => {
    expect(STAGES.length).toBe(6);
    const bossNames = new Set(STAGES.map((s) => s.bossName));
    expect(bossNames.size).toBe(6);
    for (const st of STAGES) {
      const w = createWorld({ stageId: st.id, playerCount: 1 });
      expect(w.stageId).toBe(st.id);
      expect(w.enemies.some((e) => e.kind === 'boss')).toBe(true);
      // Boss Overhaul: NO stage spawns the recycled generic miniboss;
      // mid-stage beats are ambush squads and the boss bar is boss-only.
      expect(w.enemies.some((e) => e.kind === 'miniboss')).toBe(false);
      expect(w.platforms.length).toBeGreaterThanOrEqual(8);
    }
  });

  it('spawns 4 players and scales Stage 1 boss HP by 2.3x', () => {
    const w = createWorld({ stageId: 1, playerCount: 4 });
    expect(w.players.length).toBe(4);
    const boss = w.enemies.find((e) => e.kind === 'boss')!;
    expect(boss.maxHp).toBe(Math.round(TUNING.bossHp1P * 2.3));
  });

  it('keeps gameOver false with 3 downed teammates and lets P4 revive P1', () => {
    const w = createWorld({ stageId: 1, playerCount: 4 });
    damagePlayer(w, w.players[0]!, 10);
    damagePlayer(w, w.players[1]!, 10);
    damagePlayer(w, w.players[2]!, 10);
    expect(w.players[0]!.locomotion.kind).toBe('downed');
    expect(w.gameOver).toBe(false);
    // Stand P4 next to P1 and step through revive channel.
    w.players[3]!.pos.x = w.players[0]!.pos.x + 10;
    w.players[3]!.pos.y = w.players[0]!.pos.y;
    let revived = false;
    for (let i = 0; i < 120; i++) {
      step(w, [NEUTRAL_INPUT, NEUTRAL_INPUT, NEUTRAL_INPUT, NEUTRAL_INPUT]);
      if (w.events.some((ev) => ev.type === 'PLAYER_REVIVED' && ev.playerId === 0)) {
        revived = true;
        break;
      }
    }
    expect(revived).toBe(true);
    expect(w.players[0]!.locomotion.kind).toBe('idle');
    expect(w.gameOver).toBe(false);
  });

  it('teleports a lagging P4 via DROP_POD onto lead teammate', () => {
    const w = createWorld({ stageId: 1, playerCount: 4 });
    w.camera.x = 600;
    w.players[0]!.pos.x = 900;
    w.players[3]!.pos.x = 100;
    let dropped = false;
    for (let i = 0; i < 150; i++) {
      step(w, [NEUTRAL_INPUT, NEUTRAL_INPUT, NEUTRAL_INPUT, NEUTRAL_INPUT]);
      if (w.events.some((ev) => ev.type === 'DROP_POD' && ev.playerId === 3)) {
        dropped = true;
        break;
      }
    }
    expect(dropped).toBe(true);
    expect(w.players[3]!.pos.x).toBeGreaterThan(800);
  });
});
