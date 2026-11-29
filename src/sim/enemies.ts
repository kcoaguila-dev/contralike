// Enemy simulation. The cardinal invariant: an enemy may not fire until its
// AABB has been inside the camera viewport for at least 300 ms (spec).
import { TUNING } from '../data/tuning';
import { msToTicks } from './constants';
import { bossPhaseForHp, bossVolleyCount, bossVolleyTicks, isBossKind } from './boss';
import { spawnProjectile } from './projectiles';
import { nextRandom } from './rng';
import type { EnemyState, PlayerState, WorldState } from './types';

export const FIRE_GATE_TICKS = msToTicks(TUNING.enemyFireGateMs); // 18

export function createEnemy(id: number, kind: EnemyState['kind'], x: number, y: number, playerCount: number): EnemyState {
  const base: Record<EnemyState['kind'], { w: number; h: number; hp: number; armored: boolean }> = {
    runner: { w: 30, h: 36, hp: 2, armored: false },
    rifleman: { w: 30, h: 44, hp: 3, armored: false },
    turret: { w: 34, h: 30, hp: 5, armored: true },
    sniper: { w: 30, h: 44, hp: 3, armored: false },
    miniboss: { w: 76, h: 84, hp: TUNING.minibossHp, armored: true },
    boss: { w: 110, h: 110, hp: Math.round(TUNING.bossHp1P * (TUNING.bossHpScaleByPlayers[playerCount - 1] ?? 1)), armored: true },
  };
  const d = base[kind];
  return {
    id, kind, pos: { x, y }, prevPos: { x, y }, vel: { x: 0, y: 0 },
    w: d.w, h: d.h, hp: d.hp, maxHp: d.hp, alive: true, facing: -1,
    fireCooldownTicks: 30 + id * 7, visibleTicks: 0, telegraphTicks: 0,
    phase: 1, phaseTicks: 0, spawnX: x, armored: d.armored,
  };
}

function nearestPlayer(world: WorldState, e: EnemyState): PlayerState | null {
  let best: PlayerState | null = null; let bestD = Infinity;
  for (const p of world.players) {
    if (!p.alive || p.locomotion.kind === 'downed') continue;
    const d = Math.abs(p.pos.x - e.pos.x);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

function inViewport(world: WorldState, e: EnemyState): boolean {
  const c = world.camera;
  return e.pos.x + e.w > c.x && e.pos.x < c.x + c.w && e.pos.y + e.h > c.y && e.pos.y < c.y + c.h;
}

function fireAt(world: WorldState, e: EnemyState, target: PlayerState, speed: number, count: number, spread: number): void {
  const ex = e.pos.x + e.w / 2; const ey = e.pos.y + e.h / 2;
  const tx = target.pos.x + target.spriteW / 2; const ty = target.pos.y + target.spriteH / 2;
  const base = Math.atan2(ty - ey, tx - ex);
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0 : (i / (count - 1) - 0.5) * 2;
    const ang = base + t * spread;
    spawnProjectile(world.projectiles, {
      x: ex, y: ey, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
      damage: 1, fromPlayer: false, ownerId: e.id, weapon: 'enemy', lifeTicks: 300,
    });
  }
}

export function stepEnemy(world: WorldState, e: EnemyState): void {
  e.prevPos.x = e.pos.x; e.prevPos.y = e.pos.y;
  if (!e.alive) return;
  if (e.fireCooldownTicks > 0) e.fireCooldownTicks--;
  e.phaseTicks++;

  // 300 ms visibility gate — tracked before ANY firing decision.
  if (inViewport(world, e)) e.visibleTicks++; else e.visibleTicks = 0;
  const mayFire = e.visibleTicks >= FIRE_GATE_TICKS;

  const target = nearestPlayer(world, e);
  if (target) e.facing = target.pos.x < e.pos.x ? -1 : 1;

  // Boss/miniboss phase transitions (exactly-once event via phase compare).
  if (isBossKind(e.kind)) {
    const ph = bossPhaseForHp(e);
    if (ph !== e.phase) {
      e.phase = ph; e.phaseTicks = 0;
      world.events.push({ type: 'BOSS_PHASE_CHANGE', phase: ph, hp: e.hp, maxHp: e.maxHp });
    }
  }
  if (!target) return;

  switch (e.kind) {
    case 'runner': {
      const dir = Math.sign(target.pos.x - e.pos.x) || -1;
      // Runners charge on the ground plane toward the player.
      if (Math.abs(target.pos.x - e.pos.x) > 26) e.pos.x += dir * 2.1;
      break;
    }
    case 'rifleman': {
      if (mayFire && e.fireCooldownTicks <= 0) {
        fireAt(world, e, target, 340, 1, 0);
        e.fireCooldownTicks = 95;
      }
      break;
    }
    case 'turret': {
      if (mayFire && e.fireCooldownTicks <= 0) {
        fireAt(world, e, target, 320, 1, 0);
        e.fireCooldownTicks = 120;
      }
      break;
    }
    case 'sniper': {
      // 0.35 s laser telegraph before the shot — fair tells, never cheap hits.
      if (!mayFire) { e.telegraphTicks = 0; break; }
      e.telegraphTicks++;
      if (e.telegraphTicks >= msToTicks(TUNING.sniperTelegraphMs) && e.fireCooldownTicks <= 0) {
        fireAt(world, e, target, 560, 1, 0);
        e.telegraphTicks = 0;
        e.fireCooldownTicks = 150;
      }
      break;
    }
    case 'miniboss':
    case 'boss': {
      // Slow hover drift toward mid-arena; volleys remix per phase.
      const anchor = e.spawnX;
      e.pos.x = anchor + Math.sin(world.tick / 55 + e.id) * (e.kind === 'boss' ? 46 : 26);
      if (mayFire && e.fireCooldownTicks <= 0) {
        const count = bossVolleyCount(e);
        fireAt(world, e, target, e.phase === 3 ? 360 : 315, count, e.kind === 'boss' ? 0.14 : 0.1);
        e.fireCooldownTicks = bossVolleyTicks(e);
        // Phase 2+: boss also calls in a runner.
        if (e.kind === 'boss' && e.phase >= 2 && nextRandom(world) < 0.3) {
          const r = createEnemy(900 + world.tick, 'runner', e.pos.x - 140, 444, world.playerCount);
          world.enemies.push(r);
        }
      }
      break;
    }
  }
}

export function damageEnemy(world: WorldState, e: EnemyState, damage: number, piercingWeapon: boolean): void {
  if (!e.alive) return;
  // Armored enemies take reduced damage from non-piercing, non-deflected hits.
  const dealt = e.armored && !piercingWeapon ? Math.max(1, damage - 1) : damage;
  e.hp -= dealt;
  world.events.push({ type: 'HIT_CONFIRMED', enemyId: e.id, x: e.pos.x + e.w / 2, y: e.pos.y + e.h / 2, damage: dealt, killed: e.hp <= 0 });
  if (e.hp <= 0) {
    e.alive = false;
    world.score += e.kind === 'boss' ? 5000 : e.kind === 'miniboss' ? 1500 : 100;
    world.events.push({ type: 'ENEMY_DOWN', enemyId: e.id, kind: e.kind, x: e.pos.x, y: e.pos.y });
    if (e.kind === 'boss') { world.bossDefeated = true; world.stageComplete = true; world.events.push({ type: 'STAGE_COMPLETE' }); }
  }
}
