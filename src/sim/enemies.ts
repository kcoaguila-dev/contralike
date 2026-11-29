// Enemy simulation: 7 regular enemy archetypes + miniboss + 6 bespoke stage bosses.
// Cardinal invariant: no enemy fires until its AABB has been inside the camera viewport for >= 300 ms.
import { TUNING } from '../data/tuning';
import { msToTicks } from './constants';
import { bossPhaseForHp, bossVolleyCount, bossVolleyTicks, isBossKind, parryVulnTicks, stepStageBoss } from './boss';
import { spawnProjectile } from './projectiles';
import type { EnemyState, PlayerState, ProjectileVisual, WorldState } from './types';

export const FIRE_GATE_TICKS = msToTicks(TUNING.enemyFireGateMs); // 18

export function createEnemy(
  id: number,
  kind: EnemyState['kind'],
  x: number,
  y: number,
  playerCount: number,
  bossHpBonus = 0,
  form = 1,
): EnemyState {
  const scaleIdx = Math.max(0, Math.min(3, playerCount - 1));
  const bossScale = TUNING.bossHpScaleByPlayers[scaleIdx] ?? 1;
  const base: Record<EnemyState['kind'], { w: number; h: number; hp: number; armored: boolean }> = {
    runner: { w: 30, h: 36, hp: 2, armored: false },
    rifleman: { w: 30, h: 44, hp: 3, armored: false },
    turret: { w: 34, h: 30, hp: 5, armored: true },
    sniper: { w: 30, h: 44, hp: 3, armored: false },
    shield_trooper: { w: 36, h: 46, hp: 5, armored: true },
    jetpack_drone: { w: 38, h: 32, hp: 3, armored: false },
    flamethrower: { w: 38, h: 46, hp: 6, armored: true },
    miniboss: { w: 76, h: 84, hp: Math.round((TUNING.minibossHp + Math.round(bossHpBonus * 0.35)) * (playerCount >= 3 ? 1.3 : 1)), armored: true },
    citadel_turret: { w: 40, h: 36, hp: 26, armored: true },
    boss: { w: 110, h: 110, hp: Math.round((TUNING.bossHp1P + bossHpBonus) * bossScale), armored: true },
  };
  const d = base[kind];
  if (kind === 'miniboss' && form >= 2) { d.hp = Math.round(d.hp * 1.35); }
  return {
    id, kind, pos: { x, y }, prevPos: { x, y }, vel: { x: 0, y: 0 },
    w: d.w, h: d.h, hp: d.hp, maxHp: d.hp, alive: true, facing: -1,
    fireCooldownTicks: 30 + id * 7, visibleTicks: 0, telegraphTicks: 0,
    phase: 1, phaseTicks: 0, vulnerableTicks: 0, attackStage: 0, attackKind: 'idle', attackTicks: 0, attackCycle: 0,
    spawnX: x, spawnY: y, armored: d.armored, form,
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


/** Miniboss identity rotates by stage so the mid-stage fight is never the
 *  same six times: hover gunner (S1/S4), ground charger (S2/S5), spiral
 *  sentry (S3/S6). Repeats are transformed, not copied: S4's hover mixes
 *  mortar arcs in phase 2, S5's charger is faster with a shorter temper,
 *  and S3's sentry returns as a form-2 rematch later in the same stage. */
export function minibossVariant(stageId: number): 'hover' | 'charger' | 'sentry' {
  if (stageId === 2 || stageId === 5) return 'charger';
  if (stageId === 3 || stageId === 6) return 'sentry';
  return 'hover';
}

function stepMiniboss(world: WorldState, e: EnemyState, target: PlayerState, mayFire: boolean): void {
  const variant = minibossVariant(world.stageId);
  if (variant === 'charger') {
    if (e.attackKind === 'mb_charge') {
      e.attackTicks--;
      if (e.attackTicks > 26) {
        e.telegraphTicks = e.attackTicks - 26; // rearing back: the fair tell
      } else {
        e.telegraphTicks = 0;
        const speed = 6.2 + (world.stageId === 5 ? 0.9 : 0) + e.phase * 0.5;
        e.pos.x += e.facing * speed;
        e.pos.x = Math.max(30, Math.min(e.spawnX + 140, e.pos.x));
      }
      if (e.attackTicks <= 0) {
        e.attackKind = 'idle';
        e.fireCooldownTicks = world.stageId === 5 ? 78 : 120;
      }
      return;
    }
    const dx = (target.pos.x + 16) - (e.pos.x + e.w / 2);
    e.facing = dx < 0 ? -1 : 1;
    if (Math.abs(dx) > 90) e.pos.x += Math.sign(dx) * 0.55;
    if (mayFire && e.fireCooldownTicks <= 0) {
      if (e.attackCycle % 2 === 1) {
        e.attackKind = 'mb_charge'; e.attackTicks = 50; e.attackCycle++;
      } else {
        fireAt(world, e, target, 315, 3, 0.12);
        e.attackCycle++;
        e.fireCooldownTicks = 85;
      }
    }
    return;
  }
  if (variant === 'sentry') {
    // Stationary core with rotating spiral fire; phase 2 calls in runners.
    if (e.phase === 2 && e.attackCycle === 0) {
      e.attackCycle = 1;
      world.enemies.push(createEnemy(900 + world.tick, 'runner', e.pos.x - 140, 444, world.playerCount));
      world.enemies.push(createEnemy(901 + world.tick, 'runner', e.pos.x + e.w + 70, 444, world.playerCount));
    }
    const interval = e.form >= 2 ? 7 : 9;
    if (mayFire && world.tick % interval === 0) {
      const ex = e.pos.x + e.w / 2; const ey = e.pos.y + e.h / 2;
      const baseA = world.tick * 0.13 + e.id;
      const shots = e.form >= 2 ? 3 : 2;
      for (let i = 0; i < shots; i++) {
        const ang = baseA + (i / shots) * Math.PI * 2;
        spawnProjectile(world.projectiles, {
          x: ex, y: ey, vx: Math.cos(ang) * 235, vy: Math.sin(ang) * 235,
          damage: 1, fromPlayer: false, ownerId: e.id, weapon: 'enemy', lifeTicks: 240,
        });
      }
    }
    return;
  }
  // hover (original gunner): drift + aimed volleys; S4 phase 2 mixes mortars.
  e.pos.x = e.spawnX + Math.sin(world.tick / 55 + e.id) * 26;
  if (mayFire && e.fireCooldownTicks <= 0) {
    if (world.stageId === 4 && e.phase === 2 && e.attackCycle % 2 === 1) {
      for (let i = 0; i < 3; i++) {
        spawnProjectile(world.projectiles, {
          x: e.pos.x + e.w / 2, y: e.pos.y + 10, vx: -120 - i * 70, vy: -500 - (i % 2) * 70,
          damage: 1, fromPlayer: false, ownerId: e.id, weapon: 'enemy', gravityScale: 0.55, lifeTicks: 260,
        });
      }
    } else {
      fireAt(world, e, target, 315, bossVolleyCount(e), 0.1);
    }
    e.attackCycle++;
    e.fireCooldownTicks = bossVolleyTicks(e);
  }
}

export function stepEnemy(world: WorldState, e: EnemyState): void {
  e.prevPos.x = e.pos.x; e.prevPos.y = e.pos.y;
  if (!e.alive) return;
  if (e.fireCooldownTicks > 0) e.fireCooldownTicks--;
  e.phaseTicks++;

  if (inViewport(world, e)) e.visibleTicks++; else e.visibleTicks = 0;
  const mayFire = e.visibleTicks >= FIRE_GATE_TICKS;

  const target = nearestPlayer(world, e);
  if (target && e.attackKind !== 'rail_charge') e.facing = target.pos.x < e.pos.x ? -1 : 1;

  if (e.vulnerableTicks > 0) e.vulnerableTicks--;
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
      if (Math.abs(target.pos.x - e.pos.x) > 6) e.pos.x += dir * 2.1;
      break;
    }
    case 'rifleman': {
      if (mayFire && e.fireCooldownTicks <= 0) {
        fireAt(world, e, target, 340, 1, 0);
        e.fireCooldownTicks = 95;
      }
      break;
    }
    case 'turret':
    case 'citadel_turret': {
      if (mayFire && e.fireCooldownTicks <= 0) {
        fireAt(world, e, target, 320, 1, 0);
        e.fireCooldownTicks = e.kind === 'citadel_turret' ? 135 : 120;
      }
      break;
    }
    case 'sniper': {
      if (!mayFire) { e.telegraphTicks = 0; break; }
      e.telegraphTicks++;
      if (e.telegraphTicks >= msToTicks(TUNING.sniperTelegraphMs) && e.fireCooldownTicks <= 0) {
        fireAt(world, e, target, 560, 1, 0);
        e.telegraphTicks = 0;
        e.fireCooldownTicks = 150;
      }
      break;
    }
    case 'shield_trooper': {
      // Advances slowly behind its front energy shield; fires disciplined 2-round bursts.
      const dist = Math.abs(target.pos.x - e.pos.x);
      if (dist > 120 && dist < 420) e.pos.x += e.facing * 0.75;
      if (mayFire && e.fireCooldownTicks <= 0) {
        fireAt(world, e, target, 300, 2, 0.08);
        e.fireCooldownTicks = 105;
      }
      break;
    }
    case 'jetpack_drone': {
      // Weaves in the air and drops gravity-arc plasma bombs.
      e.pos.x = e.spawnX + Math.sin(world.tick / 38 + e.id) * 68;
      e.pos.y = e.spawnY + Math.cos(world.tick / 26 + e.id) * 26;
      if (mayFire && e.fireCooldownTicks <= 0) {
        spawnProjectile(world.projectiles, {
          x: e.pos.x + e.w / 2, y: e.pos.y + e.h,
          vx: e.facing * 120, vy: -80,
          damage: 1, fromPlayer: false, ownerId: e.id, weapon: 'enemy',
          gravityScale: 0.45, lifeTicks: 220,
        });
        e.fireCooldownTicks = 95;
      }
      break;
    }
    case 'flamethrower': {
      // Mid-range cone of 3 short-lived fiery embers that punish camping.
      const dist = Math.abs(target.pos.x - e.pos.x);
      if (mayFire && e.fireCooldownTicks <= 0 && dist < 340) {
        for (let i = -1; i <= 1; i++) {
          const ang = (e.facing < 0 ? Math.PI : 0) + i * 0.14;
          spawnProjectile(world.projectiles, {
            x: e.pos.x + e.w / 2 + e.facing * 16, y: e.pos.y + 22,
            vx: Math.cos(ang) * 240, vy: Math.sin(ang) * 240,
            damage: 1, fromPlayer: false, ownerId: e.id, weapon: 'enemy', lifeTicks: 52,
          });
        }
        e.fireCooldownTicks = 55;
      }
      break;
    }
    case 'miniboss': {
      stepMiniboss(world, e, target, mayFire);
      break;
    }
    case 'boss': {
      stepStageBoss(world, e, target, mayFire, (rx) => {
        world.enemies.push(createEnemy(900 + world.tick, 'runner', rx, 444, world.playerCount));
      });
      break;
    }
  }
}

export function damageEnemy(
  world: WorldState,
  e: EnemyState,
  damage: number,
  piercingWeapon: boolean,
  hitFromX?: number,
  visual?: ProjectileVisual,
): void {
  if (!e.alive) return;
  // Omega Citadel (Stage 6) is shielded while either flanking reactor
  // turret lives: hits spark off the shield and deal no damage.
  if (e.kind === 'boss' && world.stageId === 6 && world.enemies.some((t) => t.kind === 'citadel_turret' && t.alive)) {
    world.events.push({ type: 'HIT_CONFIRMED', enemyId: e.id, x: e.pos.x + e.w / 2, y: e.pos.y + e.h / 2, damage: 0, killed: false });
    return;
  }
  // Shield Trooper blocks frontal non-piercing projectiles (forcing Laser, Arc AoE, or flanking).
  if (e.kind === 'shield_trooper' && !piercingWeapon && hitFromX !== undefined) {
    const hitInFront = (e.facing < 0 && hitFromX < e.pos.x + e.w / 2) || (e.facing > 0 && hitFromX > e.pos.x + e.w / 2);
    if (hitInFront) {
      world.events.push({ type: 'HIT_CONFIRMED', enemyId: e.id, x: e.pos.x + e.w / 2, y: e.pos.y + e.h / 2, damage: 0, killed: false });
      return;
    }
  }
  const base = e.armored && !piercingWeapon ? Math.max(1, damage - 1) : damage;
  const dealt = e.vulnerableTicks > 0 ? Math.round(base * 1.5) : base; // overheat punish window
  e.hp -= dealt;
  // A reflected parry-core orb cracking the boss open is the counterplay
  // the whole overhaul is built around.
  if (visual === 'parry_core' && isBossKind(e.kind) && e.hp > 0) {
    e.vulnerableTicks = Math.max(e.vulnerableTicks, parryVulnTicks(world.stageId));
  }
  world.events.push({ type: 'HIT_CONFIRMED', enemyId: e.id, x: e.pos.x + e.w / 2, y: e.pos.y + e.h / 2, damage: dealt, killed: e.hp <= 0 });
  if (e.hp <= 0) {
    e.alive = false;
    world.score += e.kind === 'boss' ? 5000 : e.kind === 'miniboss' ? 1500 : 150;
    world.events.push({ type: 'ENEMY_DOWN', enemyId: e.id, kind: e.kind, x: e.pos.x + e.w / 2, y: e.pos.y + e.h / 2 });
    if (e.kind === 'boss') { world.bossDefeated = true; world.stageComplete = true; world.events.push({ type: 'STAGE_COMPLETE' }); }
  }
}
