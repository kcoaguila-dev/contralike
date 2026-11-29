// Boss Overhaul Phases A+B — distinct boss verbs, parry-core counterplay,
// overheat punish windows, true laser beam, boss reset on respawn, and
// the Stage 6 turret shield. Sim-level and deterministic throughout.
import { describe, expect, it } from 'vitest';
// @ts-expect-error - test-only Node import; the project intentionally ships no @types/node
import { readFileSync } from 'node:fs';
import { createWorld, resetBossesOnRespawn, step } from '../src/sim/sim';
import { nextBossAttack, stepStageBoss } from '../src/sim/boss';
import { damageEnemy } from '../src/sim/enemies';
import { spawnProjectile } from '../src/sim/projectiles';
import { getStage } from '../src/data/stages';
import { NEUTRAL_INPUT, type EnemyState, type PlayerInput, type WorldState } from '../src/sim/types';

const inp = (p: Partial<PlayerInput>): PlayerInput => ({ ...NEUTRAL_INPUT, ...p });

function pngSize(path: string): [number, number] {
  const b = readFileSync(path);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

/** Isolate a stage boss in its arena with the player in front of it. */
function bossArena(stageId: number): { w: WorldState; boss: EnemyState } {
  const w = createWorld({ stageId, playerCount: 1, mode: 'standard' });
  w.graceTicks = 0;
  const boss = w.enemies.find((e) => e.kind === 'boss')!;
  for (const e of w.enemies) if (e !== boss && e.kind !== 'citadel_turret') e.alive = false;
  const p = w.players[0]!;
  p.pos.x = boss.pos.x - 260; p.pos.y = 432;
  p.prevPos.x = p.pos.x; p.prevPos.y = p.pos.y;
  w.camera.x = Math.max(0, boss.pos.x - 520);
  return { w, boss };
}

/** Drive the boss AI directly (no full step) and observe its output. */
function driveBoss(w: WorldState, boss: EnemyState, ticks: number, onTick?: () => void): void {
  const target = w.players[0]!;
  for (let i = 0; i < ticks; i++) {
    if (boss.attackKind === 'idle') boss.fireCooldownTicks = 0;
    stepStageBoss(w, boss, target, true, () => {});
    w.tick++;
    onTick?.();
    // Mirror what step()/stepEnemy() do to these counters each tick.
    if (w.bossVentPulseTicks > 0) w.bossVentPulseTicks--;
    if (boss.vulnerableTicks > 0) boss.vulnerableTicks--;
    if (i % 90 === 89) for (const pr of w.projectiles) pr.active = false; // keep the pool fresh
  }
}

describe('parry-core counterplay (Phase A)', () => {
  it('deflecting a parry_core returns it at 18 damage and cracks the boss open for 1.5x', () => {
    const { w, boss } = bossArena(1);
    const p = w.players[0]!;
    const orb = spawnProjectile(w.projectiles, {
      x: p.pos.x + 40, y: p.pos.y + 24, vx: -175, vy: 0,
      damage: 1, fromPlayer: false, ownerId: boss.id, weapon: 'enemy', lifeTicks: 300, visual: 'parry_core',
    })!;
    step(w, [inp({ moveX: 1, deflectPressed: true })]);
    expect(orb.deflected).toBe(true);
    expect(orb.fromPlayer).toBe(true);
    expect(orb.damage).toBe(18);

    // Fly the returned core into the boss.
    const hpBefore = boss.hp;
    orb.pos.x = boss.pos.x + boss.w / 2; orb.pos.y = boss.pos.y + boss.h / 2;
    orb.prevPos.x = orb.pos.x; orb.prevPos.y = orb.pos.y;
    step(w, [inp({})]);
    expect(boss.hp).toBe(hpBefore - 18);
    expect(boss.vulnerableTicks).toBe(150);

    // While the window is open the boss cannot start attacks...
    boss.fireCooldownTicks = 0;
    stepStageBoss(w, boss, p, true, () => {});
    expect(boss.attackKind).toBe('idle');
    // ...and takes 1.5x damage (a piercing 2 -> 3).
    const shot = spawnProjectile(w.projectiles, {
      x: boss.pos.x + boss.w / 2, y: boss.pos.y + boss.h / 2, vx: 10, vy: 0,
      damage: 2, fromPlayer: true, ownerId: p.id, weapon: 'laser', lifeTicks: 60,
    })!;
    expect(shot.active).toBe(true);
    const hp2 = boss.hp;
    w.hitStopTicks = 0; // the parry hit's hit-stop must not eat this step
    step(w, [inp({})]);
    expect(boss.hp).toBe(hp2 - 3);
  });

  it('Stage 1 & 2 bosses emit distinct visual attack types', () => {
    const seen = new Set<string>();
    const kinds = new Set<string>();
    const a = bossArena(1);
    driveBoss(a.w, a.boss, 900, () => {
      kinds.add(a.boss.attackKind);
      for (const pr of a.w.projectiles) if (pr.active && pr.visual) seen.add(pr.visual);
    });
    expect(seen.has('shockwave')).toBe(true);
    expect(seen.has('parry_core')).toBe(true);
    expect(kinds.has('claw_slam')).toBe(true);

    const seen2 = new Set<string>();
    const b = bossArena(2);
    driveBoss(b.w, b.boss, 900, () => {
      for (const pr of b.w.projectiles) if (pr.active && pr.visual) seen2.add(pr.visual);
    });
    expect(seen2.has('mortar')).toBe(true);
    expect(nextBossAttack(1, 2, 1)).toBe('parry_core');
    expect(nextBossAttack(2, 1, 1)).toBe('rail_charge');
  });

  it('the laser sweep is a true beam: standing players are hit, crouching players are safe', () => {
    for (const crouch of [false, true]) {
      const { w, boss } = bossArena(1);
      const p = w.players[0]!;
      boss.attackKind = 'laser_sweep';
      boss.attackTicks = 20;
      boss.fireCooldownTicks = 9999;
      for (let t = 0; t < 20; t++) step(w, [inp(crouch ? { moveY: 1 } : {})]);
      if (crouch) expect(p.hp).toBe(3);
      else expect(p.hp).toBeLessThan(3);
    }
  });

  it('Stage 2: a completed locomotive ram leaves the boiler overheated (vulnerable 120)', () => {
    const { w, boss } = bossArena(2);
    let sawCharge = false;
    let vulnAfterCharge = 0;
    let prevKind = boss.attackKind;
    driveBoss(w, boss, 2400, () => {
      if (boss.attackKind === 'rail_charge') sawCharge = true;
      if (prevKind === 'rail_charge' && boss.attackKind !== 'rail_charge') {
        vulnAfterCharge = Math.max(vulnAfterCharge, boss.vulnerableTicks);
      }
      prevKind = boss.attackKind;
    });
    expect(sawCharge).toBe(true);
    expect(vulnAfterCharge).toBe(120);
  });
});

describe('boss reset on death / checkpoint respawn', () => {
  it('resetBossesOnRespawn restores full HP, Phase 1, spawn anchor, and clears enemy shots', () => {
    const { w, boss } = bossArena(1);
    boss.hp = 40;
    boss.phase = 2;
    boss.attackKind = 'volley';
    boss.attackTicks = 30;
    boss.vulnerableTicks = 90;
    boss.pos.x = boss.spawnX - 300;
    const stray = spawnProjectile(w.projectiles, {
      x: boss.pos.x, y: boss.pos.y, vx: -200, vy: 0,
      damage: 1, fromPlayer: false, ownerId: boss.id, weapon: 'enemy', lifeTicks: 300,
    })!;
    resetBossesOnRespawn(w);
    expect(boss.hp).toBe(boss.maxHp);
    expect(boss.phase).toBe(1);
    expect(boss.attackKind).toBe('idle');
    expect(boss.attackTicks).toBe(0);
    expect(boss.vulnerableTicks).toBe(0);
    expect(boss.pos.x).toBe(boss.spawnX);
    expect(boss.pos.y).toBe(boss.spawnY);
    expect(stray.active).toBe(false);
  });

  it('a damaged Phase 2 boss resets to full HP and Phase 1 when the solo player respawns', () => {
    const { w, boss } = bossArena(1);
    const p = w.players[0]!;
    boss.hp = Math.floor(boss.maxHp * 0.4); // phase 2 territory
    boss.phase = 2;
    p.alive = false;
    p.hp = 0;
    let resetSeen = false;
    for (let t = 0; t < 300 && !resetSeen; t++) {
      step(w, [inp({})]);
      if (w.events.some((e) => e.type === 'PLAYER_RESPAWNED')) {
        expect(boss.hp).toBe(boss.maxHp);
        expect(boss.phase).toBe(1);
        expect(boss.attackKind).toBe('idle');
        resetSeen = true;
      }
    }
    expect(resetSeen).toBe(true);
  });
});

describe('Phase B — Stages 3-6 boss identities', () => {
  it('Stage 3 Valkyrie dive-bombs and fans ice shards; Phase 2 adds frost parry cores', () => {
    const { w, boss } = bossArena(3);
    const kinds = new Set<string>();
    const visuals = new Set<string>();
    driveBoss(w, boss, 1200, () => {
      kinds.add(boss.attackKind);
      for (const pr of w.projectiles) if (pr.active && pr.visual) visuals.add(pr.visual);
    });
    expect(kinds.has('dive_swoop')).toBe(true);
    expect(visuals.has('ice_shard')).toBe(true);

    boss.phase = 2;
    boss.hp = Math.floor(boss.maxHp / 2);
    const visuals2 = new Set<string>();
    driveBoss(w, boss, 1200, () => {
      for (const pr of w.projectiles) if (pr.active && pr.visual) visuals2.add(pr.visual);
    });
    expect(visuals2.has('parry_core')).toBe(true);
  });

  it('Stage 4 Colossus quakes pulse the boss-arena flame vents; every second quake overheats it', () => {
    const stage = getStage(4);
    const synced = (stage.hazards ?? []).filter((h) => h.bossSynced);
    expect(synced).toHaveLength(2);

    const { w, boss } = bossArena(4);
    let pulses = 0;
    let prevPulse = 0;
    let sawVuln = false;
    driveBoss(w, boss, 3600, () => {
      if (w.bossVentPulseTicks > prevPulse + 60) pulses++;
      prevPulse = w.bossVentPulseTicks;
      if (boss.vulnerableTicks >= 110) sawVuln = true;
    });
    expect(pulses).toBeGreaterThanOrEqual(2);
    expect(sawVuln).toBe(true);
  });

  it('Stage 5 Warden blinks and rings parry-core orbs at the player', () => {
    const { w, boss } = bossArena(5);
    let orbsInRing = 0;
    driveBoss(w, boss, 1500, () => {
      if (boss.attackKind === 'teleport_ring' || boss.attackTicks > 0) {
        orbsInRing = Math.max(
          orbsInRing,
          w.projectiles.filter((pr) => pr.active && pr.visual === 'parry_core').length,
        );
      }
    });
    expect(orbsInRing).toBeGreaterThanOrEqual(2);
  });

  it('Stage 6 Omega Citadel is shielded while its flanking turrets live, vulnerable once both fall', () => {
    const w = createWorld({ stageId: 6, playerCount: 1, mode: 'standard' });
    const boss = w.enemies.find((e) => e.kind === 'boss')!;
    const turrets = w.enemies.filter((e) => e.kind === 'citadel_turret');
    expect(turrets).toHaveLength(2);

    const hp = boss.hp;
    damageEnemy(w, boss, 25, true);
    expect(boss.hp).toBe(hp); // shielded: no damage

    for (const t of turrets) damageEnemy(w, t, 999, true);
    expect(turrets.every((t) => !t.alive)).toBe(true);
    damageEnemy(w, boss, 25, true);
    expect(boss.hp).toBe(hp - 25); // shield down: damage lands
  });
});

describe('boss FX sprite assets', () => {
  it('the five new PNGs have exact spec dimensions', () => {
    const dir = 'public/assets/sprites/';
    expect(pngSize(dir + 'fx_shockwave.png')).toEqual([56, 24]);
    expect(pngSize(dir + 'fx_parry_core.png')).toEqual([40, 20]);
    expect(pngSize(dir + 'fx_mortar.png')).toEqual([16, 16]);
    expect(pngSize(dir + 'fx_ice_shard.png')).toEqual([18, 12]);
    expect(pngSize(dir + 'citadel_turret.png')).toEqual([40, 36]);
  });
});
