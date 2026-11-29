import { describe, expect, it } from 'vitest';
import { nextBossAttack } from '../src/sim/boss';
import { createEnemy, damageEnemy } from '../src/sim/enemies';
import { createWorld, step } from '../src/sim/sim';
import { NEUTRAL_INPUT } from '../src/sim/types';

describe('Craft upgrade: bespoke bosses, hazards & new enemies', () => {
  it('assigns distinct bespoke attacks across all 6 stage bosses', () => {
    expect(nextBossAttack(1, 1, 1)).toBe('claw_slam');
    expect(nextBossAttack(2, 1, 1)).toBe('rail_charge');
    expect(nextBossAttack(2, 2, 1)).toBe('mortar_rain');
    expect(nextBossAttack(3, 1, 1)).toBe('ice_wave');
    expect(nextBossAttack(4, 1, 1)).toBe('mortar_rain');
    expect(nextBossAttack(5, 1, 1)).toBe('teleport_ring');
    expect(nextBossAttack(6, 2, 1)).toBe('laser_sweep');
  });

  it('Shield Trooper blocks frontal non-piercing shots but takes damage from piercing laser or flank', () => {
    const w = createWorld({ stageId: 2, playerCount: 1 });
    const st = createEnemy(99, 'shield_trooper', 400, 434, 1);
    st.facing = -1; // facing left
    const hp0 = st.hp;
    // Frontal non-piercing hit from left -> blocked (0 damage)
    damageEnemy(w, st, 2, false, 350);
    expect(st.hp).toBe(hp0);
    // Piercing hit from front -> penetrates shield
    damageEnemy(w, st, 2, true, 350);
    expect(st.hp).toBe(hp0 - 2);
    // Non-piercing flank hit from behind (right side) -> damages
    damageEnemy(w, st, 2, false, 460);
    expect(st.hp).toBeLessThan(hp0 - 2);
  });

  it('moving platforms carry a grounded player horizontally in Stage 2', () => {
    const w = createWorld({ stageId: 2, playerCount: 1 });
    const moving = w.platforms.find((p) => p.motion?.axis === 'x')!;
    const p = w.players[0]!;
    p.pos.x = moving.rect.x + 20;
    p.pos.y = moving.rect.y - p.spriteH;
    p.grounded = true;
    const startX = p.pos.x;
    for (let i = 0; i < 20; i++) step(w, [NEUTRAL_INPUT]);
    expect(Math.abs(p.pos.x - startX)).toBeGreaterThan(5);
  });

  it('crumbling bridges shake and collapse after a player steps on them in Stage 3', () => {
    const w = createWorld({ stageId: 3, playerCount: 1 });
    const bridge = w.platforms.find((p) => p.crumble !== undefined)!;
    const p = w.players[0]!;
    p.pos.x = bridge.rect.x + 20;
    p.pos.y = bridge.rect.y - p.spriteH;
    p.grounded = true;
    step(w, [NEUTRAL_INPUT]);
    expect(bridge.crumble?.state).toBe('shaking');
    for (let i = 0; i < 40; i++) step(w, [NEUTRAL_INPUT]);
    expect(bridge.crumble?.state).toBe('gone');
  });

  it('timed laser grids cycle active and damage vulnerable players in Stage 5', () => {
    const w = createWorld({ stageId: 5, playerCount: 1 });
    const hz = w.hazards[0]!;
    const p = w.players[0]!;
    p.pos.x = hz.rect.x - 10;
    p.pos.y = hz.rect.y + 40;
    const startHp = p.hp;
    for (let i = 0; i < 10; i++) step(w, [NEUTRAL_INPUT]);
    expect(hz.active).toBe(true);
    expect(p.hp).toBeLessThan(startHp);
  });
});
