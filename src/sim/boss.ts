// Bespoke Boss AI & phase logic for all 6 stage bosses + minibosses.
// Every stage boss has its own attack rotation, telegraphing, and counterplay.
import { spawnProjectile } from './projectiles';
import { nextRandom } from './rng';
import type { BossAttackKind, EnemyState, PlayerState, WorldState } from './types';

export function bossPhaseForHp(e: EnemyState): number {
  const ratio = e.hp / e.maxHp;
  if (e.kind === 'miniboss') return ratio <= 0.5 ? 2 : 1;
  if (ratio <= 0.33) return 3;
  if (ratio <= 0.66) return 2;
  return 1;
}

export function bossVolleyTicks(e: EnemyState): number {
  if (e.kind === 'miniboss') return e.phase === 2 ? 52 : 78;
  return e.phase === 3 ? 44 : e.phase === 2 ? 62 : 84;
}

export function bossVolleyCount(e: EnemyState): number {
  if (e.kind === 'miniboss') return e.phase === 2 ? 5 : 3;
  return e.phase === 3 ? 7 : e.phase === 2 ? 5 : 3;
}

export function isBossKind(kind: EnemyState['kind']): boolean {
  return kind === 'boss' || kind === 'miniboss';
}

function fireFan(world: WorldState, e: EnemyState, target: PlayerState, speed: number, count: number, spread: number): void {
  const ex = e.pos.x + e.w / 2;
  const ey = e.pos.y + e.h / 2;
  const tx = target.pos.x + target.spriteW / 2;
  const ty = target.pos.y + target.spriteH / 2;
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

function fireGroundShockwave(world: WorldState, e: EnemyState, dir: 1 | -1, speed: number): void {
  spawnProjectile(world.projectiles, {
    x: e.pos.x + (dir < 0 ? 6 : e.w - 6),
    y: e.pos.y + e.h - 10,
    vx: dir * speed,
    vy: 0,
    damage: 1,
    fromPlayer: false,
    ownerId: e.id,
    weapon: 'enemy',
    lifeTicks: 240,
  });
}

function fireMortarBarrage(world: WorldState, e: EnemyState, count: number): void {
  const ex = e.pos.x + e.w / 2;
  const ey = e.pos.y + 12;
  for (let i = 0; i < count; i++) {
    const vx = -140 - i * 85 - nextRandom(world) * 40;
    const vy = -520 - (i % 2) * 90;
    spawnProjectile(world.projectiles, {
      x: ex, y: ey, vx, vy,
      damage: 1, fromPlayer: false, ownerId: e.id, weapon: 'enemy',
      gravityScale: 0.55, lifeTicks: 260,
    });
  }
}

function fireRadialRing(world: WorldState, e: EnemyState, count: number, speed: number, angleOffset = 0): void {
  const ex = e.pos.x + e.w / 2;
  const ey = e.pos.y + e.h / 2;
  for (let i = 0; i < count; i++) {
    const ang = angleOffset + (i / count) * Math.PI * 2;
    spawnProjectile(world.projectiles, {
      x: ex, y: ey, vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
      damage: 1, fromPlayer: false, ownerId: e.id, weapon: 'enemy', lifeTicks: 260,
    });
  }
}

/** Pick the next bespoke attack for a given stage boss. */
export function nextBossAttack(stageId: number, cycle: number, phase: number): BossAttackKind {
  switch (stageId) {
    case 1: // Dockyard Leviathan: Claw Slam Shockwave + Rotary Fan + Sweeping Beam
      return cycle % 3 === 1 ? 'claw_slam' : (phase >= 2 && cycle % 3 === 2 ? 'laser_sweep' : 'volley');
    case 2: // Rail Dreadnought: Locomotive Ram Charge + Mortar Barrage + Rail Volley
      return cycle % 3 === 1 ? 'rail_charge' : cycle % 3 === 2 ? 'mortar_rain' : 'volley';
    case 3: // Cryo Valkyrie: High Swoop Ice-Wave + Radial Shatter
      return cycle % 2 === 1 ? 'ice_wave' : 'volley';
    case 4: // Forge Colossus: Molten Rain + Twin Ground Quake
      return cycle % 2 === 1 ? 'mortar_rain' : 'claw_slam';
    case 5: // Archon Warden: Blink Teleport + Cross-Laser Ring
      return cycle % 2 === 1 ? 'teleport_ring' : 'laser_sweep';
    default: // Stage 6 Omega Citadel: Full Multi-Attack Gauntlet
      return (['volley', 'mortar_rain', 'laser_sweep', 'teleport_ring'] as const)[cycle % 4]!;
  }
}

/** Step bespoke stage boss movement & attack state machine. */
export function stepStageBoss(
  world: WorldState,
  e: EnemyState,
  target: PlayerState,
  mayFire: boolean,
  spawnRunner: (x: number) => void,
): void {
  // Stage-specific base motion when not charging/teleporting.
  if (e.attackKind !== 'rail_charge') {
    if (world.stageId === 3 || world.stageId === 5) {
      // Aerial bosses (Cryo Valkyrie & Archon Warden) weave in a figure-8 hover.
      e.pos.x = e.spawnX + Math.sin(world.tick / 42 + e.id) * 78;
      e.pos.y = e.spawnY - 46 + Math.sin(world.tick / 24) * 34;
    } else {
      e.pos.x = e.spawnX + Math.sin(world.tick / 55 + e.id) * 46;
    }
  }

  // Handle active multi-tick bespoke attack states.
  if (e.attackTicks > 0) {
    e.attackTicks--;
    if (e.attackKind === 'claw_slam') {
      e.telegraphTicks = e.attackTicks > 18 ? e.attackTicks - 18 : 0;
      if (e.attackTicks === 18) {
        // Impact frame: shake + twin low ground shockwaves.
        world.shakeTicks = Math.max(world.shakeTicks, 8);
        fireGroundShockwave(world, e, -1, 340 + e.phase * 35);
        if (e.phase >= 2) fireGroundShockwave(world, e, 1, 340);
      }
    } else if (e.attackKind === 'rail_charge') {
      // 24 ticks telegraph, 36 ticks ram left, 30 ticks reverse back to anchor.
      if (e.attackTicks > 66) {
        e.telegraphTicks = e.attackTicks - 66;
      } else if (e.attackTicks > 30) {
        e.telegraphTicks = 0;
        e.pos.x = Math.max(world.camera.x + 40, e.pos.x - (7.5 + e.phase * 1.2));
      } else {
        e.pos.x += (e.spawnX - e.pos.x) * 0.14;
      }
    } else if (e.attackKind === 'laser_sweep') {
      // 24 ticks telegraph laser, then rapid 5-shot sweeping beam fan.
      if (e.attackTicks > 20) {
        e.telegraphTicks = e.attackTicks - 20;
      } else if (e.attackTicks % 4 === 0) {
        e.telegraphTicks = 0;
        const sweep = ((20 - e.attackTicks) / 20 - 0.5) * 0.65;
        const ex = e.pos.x + e.w / 2;
        const ey = e.pos.y + e.h / 2;
        const ang = Math.PI + sweep;
        spawnProjectile(world.projectiles, {
          x: ex, y: ey, vx: Math.cos(ang) * 440, vy: Math.sin(ang) * 440,
          damage: 1, fromPlayer: false, ownerId: e.id, weapon: 'enemy', lifeTicks: 220,
        });
      }
    } else if (e.attackKind === 'teleport_ring') {
      if (e.attackTicks === 24) {
        // Blink to opposite side of boss arena and unleash an 8-way/12-way ring.
        const arenaCenter = world.camera.x + world.camera.w * 0.55;
        e.spawnX = e.pos.x > arenaCenter ? world.camera.x + 160 : world.camera.x + world.camera.w - 190;
        e.pos.x = e.spawnX;
        e.prevPos.x = e.pos.x;
        fireRadialRing(world, e, e.phase >= 2 ? 10 : 8, 280, world.tick * 0.05);
      }
    }
    if (e.attackTicks === 0) {
      e.attackKind = 'idle';
      e.telegraphTicks = 0;
    }
    return;
  }

  if (!mayFire || e.fireCooldownTicks > 0) return;

  const atk = nextBossAttack(world.stageId, e.attackCycle++, e.phase);
  e.attackKind = atk;
  e.fireCooldownTicks = bossVolleyTicks(e);

  switch (atk) {
    case 'claw_slam':
      e.attackTicks = 38;
      e.telegraphTicks = 20;
      break;
    case 'rail_charge':
      e.attackTicks = 90;
      e.telegraphTicks = 24;
      break;
    case 'mortar_rain':
      fireMortarBarrage(world, e, 3 + e.phase);
      e.attackKind = 'idle';
      break;
    case 'ice_wave':
      fireFan(world, e, target, 330, 4 + e.phase, 0.22);
      e.attackKind = 'idle';
      break;
    case 'laser_sweep':
      e.attackTicks = 44;
      e.telegraphTicks = 24;
      break;
    case 'teleport_ring':
      e.attackTicks = 32;
      e.telegraphTicks = 10;
      break;
    default: {
      const count = bossVolleyCount(e);
      fireFan(world, e, target, e.phase === 3 ? 360 : 315, count, 0.14);
      e.attackKind = 'idle';
      if (world.stageId === 1 && e.phase >= 2 && nextRandom(world) < 0.3) {
        spawnRunner(e.pos.x - 140);
      }
      break;
    }
  }
}
