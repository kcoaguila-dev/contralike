// Variety pass (research-backed): the campaign must not repeat one skeleton,
// one miniboss, and one weapon kit six times. These tests pin the fixes:
// rotating miniboss variants, a transformed rematch, a stage with NO
// miniboss, a mid-campaign weapon debut (FLAME, Stage 4), and a second
// hazard family (flame vents) joining the laser grids.
import { describe, expect, it } from 'vitest';
import { STAGES } from '../src/data/stages';
import { WEAPONS } from '../src/data/tuning';
import { createEnemy, minibossVariant } from '../src/sim/enemies';
import { createWorld, step } from '../src/sim/sim';
import { NEUTRAL_INPUT } from '../src/sim/types';

function stage(id: number) {
  const s = STAGES.find((st) => st.id === id);
  if (!s) throw new Error(`stage ${id} missing`);
  return s;
}

describe('stage skeleton variety (data)', () => {
  it('Stage 6 has NO miniboss — an elite gauntlet breaks the skeleton', () => {
    expect(stage(6).enemies.filter((e) => e.kind === 'miniboss')).toHaveLength(0);
    expect(stage(6).enemies.filter((e) => e.kind === 'boss')).toHaveLength(1);
  });

  it('Stage 3 has two minibosses, the second a form-2 transformed rematch', () => {
    const mbs = stage(3).enemies.filter((e) => e.kind === 'miniboss');
    expect(mbs).toHaveLength(2);
    expect(mbs[0]?.form ?? 1).toBe(1);
    expect(mbs[1]?.form).toBe(2);
    expect((mbs[1]?.x ?? 0)).toBeGreaterThan(mbs[0]?.x ?? 0);
  });

  it('every other stage keeps exactly one miniboss and one boss', () => {
    for (const id of [1, 2, 4, 5]) {
      expect(stage(id).enemies.filter((e) => e.kind === 'miniboss'), `stage ${id}`).toHaveLength(1);
      expect(stage(id).enemies.filter((e) => e.kind === 'boss'), `stage ${id}`).toHaveLength(1);
    }
  });

  it('miniboss variants rotate: hover, charger, sentry across the campaign', () => {
    expect(minibossVariant(1)).toBe('hover');
    expect(minibossVariant(2)).toBe('charger');
    expect(minibossVariant(3)).toBe('sentry');
    expect(minibossVariant(4)).toBe('hover');
    expect(minibossVariant(5)).toBe('charger');
    expect(minibossVariant(6)).toBe('sentry');
  });

  it('form-2 minibosses are tougher than form-1', () => {
    const f1 = createEnemy(1, 'miniboss', 0, 0, 1, 0, 1);
    const f2 = createEnemy(1, 'miniboss', 0, 0, 1, 0, 2);
    expect(f2.maxHp).toBeGreaterThan(f1.maxHp);
    expect(f2.form).toBe(2);
  });
});

describe('FLAME weapon — the mid-campaign debut', () => {
  it('exists as a short-range piercing stream weapon', () => {
    const f = WEAPONS.flame;
    expect(f.piercing).toBe(true);
    expect(f.lifeTicks).toBeDefined();
    expect(f.lifeTicks!).toBeLessThanOrEqual(20); // ~120 px of range, not a rifle
    expect(f.cooldownMs).toBeLessThan(100); // a stream, not single shots
  });

  it('debuts in Stage 4 and appears in 5 and 6, but not in stages 1-3', () => {
    for (const id of [4, 5, 6]) {
      expect(stage(id).pickups.some((p) => p.weapon === 'flame'), `stage ${id}`).toBe(true);
    }
    for (const id of [1, 2, 3]) {
      expect(stage(id).pickups.some((p) => p.weapon === 'flame'), `stage ${id}`).toBe(false);
    }
  });

  it('firing FLAME spawns short-lived projectiles', () => {
    const w = createWorld({ stageId: 4, playerCount: 1 });
    w.graceTicks = 0;
    const p = w.players[0]!;
    p.weapons = ['flame', null];
    p.fireCooldownTicks = 0;
    step(w, [{ ...NEUTRAL_INPUT, fireHeld: true }]);
    const shots = w.projectiles.filter((pr) => pr.active && pr.fromPlayer);
    expect(shots.length).toBeGreaterThan(0);
    expect(shots[0]?.weapon).toBe('flame');
    expect(shots[0]?.lifeTicks).toBeLessThanOrEqual(20);
  });
});

describe('miniboss variants behave differently (sim)', () => {
  it('charger (S2) closes distance and charges — it does not hover in place', () => {
    const w = createWorld({ stageId: 2, playerCount: 1 });
    w.graceTicks = 0;
    const mb = w.enemies.find((e) => e.kind === 'miniboss')!;
    const p = w.players[0]!;
    p.pos.x = mb.pos.x - 320; p.pos.y = 432;
    w.camera.x = Math.max(0, mb.pos.x - 480);
    let minX = mb.pos.x;
    let sawCharge = false;
    for (let i = 0; i < 600; i++) {
      step(w, [NEUTRAL_INPUT]);
      if (!mb.alive) break;
      minX = Math.min(minX, mb.pos.x);
      if (mb.attackKind === 'mb_charge') sawCharge = true;
    }
    expect(mb.spawnX - minX).toBeGreaterThan(70); // walked/charged toward the player
    expect(sawCharge).toBe(true);
  });

  it('sentry (S3) fires a rotating spiral — projectiles leave in many directions', () => {
    const w = createWorld({ stageId: 3, playerCount: 1 });
    w.graceTicks = 0;
    const mb = w.enemies.find((e) => e.kind === 'miniboss')!;
    const p = w.players[0]!;
    p.pos.x = mb.pos.x - 260; p.pos.y = 432;
    w.camera.x = Math.max(0, mb.pos.x - 480);
    const buckets = new Set<number>();
    for (let i = 0; i < 300; i++) {
      step(w, [NEUTRAL_INPUT]);
      for (const pr of w.projectiles) {
        if (pr.active && !pr.fromPlayer) {
          buckets.add(Math.round(Math.atan2(pr.vel.y, pr.vel.x) / (Math.PI / 4)));
        }
      }
    }
    expect(buckets.size).toBeGreaterThanOrEqual(5); // spiral, not an aimed fan
    expect(Math.abs(mb.pos.x - mb.spawnX)).toBeLessThan(2); // sentry holds position
  });
});

describe('flame vents — the second hazard family', () => {
  it('Stage 4 has flame vents; Stage 6 mixes vents with laser grids', () => {
    expect(stage(4).hazards?.filter((h) => h.kind === 'flame_vent').length).toBeGreaterThanOrEqual(3);
    const s6 = stage(6).hazards ?? [];
    expect(s6.some((h) => h.kind === 'flame_vent')).toBe(true);
    expect(s6.some((h) => h.kind === 'laser_grid')).toBe(true);
  });

  it('an active vent burns a player standing in the column; an idle one does not', () => {
    const w = createWorld({ stageId: 4, playerCount: 1 });
    w.graceTicks = 0;
    const vent = w.hazards.find((h) => h.kind === 'flame_vent' && h.phaseOffset === 85)!;
    const p = w.players[0]!;
    p.pos.x = vent.rect.x + 1; p.pos.y = 432;
    // Ticks 0..40: phase runs 85..125 of 170 — never active, never telegraphing.
    for (let i = 0; i < 40; i++) step(w, [NEUTRAL_INPUT]);
    expect(vent.active).toBe(false);
    expect(p.hp).toBe(3);
    // Keep standing there until the vent fires: it must burn.
    let burned = false;
    for (let i = 0; i < 200 && !burned; i++) {
      step(w, [NEUTRAL_INPUT]);
      if (vent.active && p.hp < 3) burned = true;
      p.pos.x = vent.rect.x + 1; p.pos.y = 432; // hold position in the column
    }
    expect(burned).toBe(true);
  });
});
