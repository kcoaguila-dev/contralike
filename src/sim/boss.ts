// Bespoke Boss AI & phase logic for all 6 stage bosses + minibosses.
// Every stage boss has its own attack rotation, telegraphing, and counterplay.
import { spawnProjectile } from './projectiles';
import { nextRandom } from './rng';
import { damagePlayer } from './player';
import { getStage } from '../data/stages';
import type { BossAttackKind, EnemyState, PlayerState, ProjectileVisual, WorldState } from './types';

/** Overheat punish window granted when a parry_core orb is reflected
 *  back into its boss. The Archon Warden (Stage 5) recovers faster. */
export function parryVulnTicks(stageId: number): number {
  return stageId === 5 ? 140 : 150;
}

/** The sweeping laser is a true beam at grounded head height: it clips
 *  a standing player's hurtbox (top at groundY-35) but passes over a
 *  crouching one (top at groundY-31). Shared by sim (hit test) and
 *  renderer (beam drawing) so the visual IS the hitbox. */
export function laserBeamBand(world: WorldState): { y: number; half: number } {
  return { y: getStage(world.stageId).groundY - 35, half: 2 };
}

/** Where a dive_swoop lands: the far side of the arena, low. Shared by
 *  the sim (velocity) and the renderer (telegraph line). */
export function diveTargetFor(world: WorldState, e: EnemyState): { x: number; y: number } {
  const cam = world.camera;
  const center = e.pos.x + e.w / 2;
  const x = center > cam.x + cam.w / 2 ? cam.x + 120 : cam.x + cam.w - 120 - e.w;
  return { x, y: getStage(world.stageId).groundY - e.h + 6 };
}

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

function fireFan(world: WorldState, e: EnemyState, target: PlayerState, speed: number, count: number, spread: number, visual?: ProjectileVisual): void {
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
      ...(visual ? { visual } : {}),
    });
  }
}

/** Slow, bright, unmistakably parryable orb. Deflecting it back into
 *  the boss deals 18 and opens the overheat punish window. */
export function fireParryCore(world: WorldState, e: EnemyState, target: PlayerState, angleJitter = 0): void {
  const ex = e.pos.x + e.w / 2;
  const ey = e.pos.y + e.h / 2;
  const tx = target.pos.x + target.spriteW / 2;
  const ty = target.pos.y + target.spriteH / 2;
  const ang = Math.atan2(ty - ey, tx - ex) + angleJitter;
  spawnProjectile(world.projectiles, {
    x: ex, y: ey, vx: Math.cos(ang) * 175, vy: Math.sin(ang) * 175,
    damage: 1, fromPlayer: false, ownerId: e.id, weapon: 'enemy', lifeTicks: 420,
    visual: 'parry_core',
  });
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
    visual: 'shockwave',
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
      gravityScale: 0.55, lifeTicks: 260, visual: 'mortar',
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

/** Pick the next bespoke attack for a given stage boss. Every boss
 *  rotates through distinct player verbs: jump the wave, parry the
 *  core, crouch the beam, climb for the charge, scatter for mortars. */
export function nextBossAttack(stageId: number, cycle: number, phase: number): BossAttackKind {
  switch (stageId) {
    case 1: // Dockyard Leviathan: shockwave to jump, parry-core to return, aimed burst; beam joins in phase 2+
      if (cycle % 3 === 1) return 'claw_slam';
      if (cycle % 3 === 2) return phase >= 2 && cycle % 6 === 5 ? 'laser_sweep' : 'parry_core';
      return 'volley';
    case 2: // Rail Dreadnought: full-track ram, mortar barrage, rail volley
      return cycle % 3 === 1 ? 'rail_charge' : cycle % 3 === 2 ? 'mortar_rain' : 'volley';
    case 3: // Cryo Valkyrie: ice-shard fans, arena dive swoops, frost parry orb in phase 2+
      if (cycle % 3 === 1) return 'ice_wave';
      if (cycle % 3 === 2) return 'dive_swoop';
      return phase >= 2 ? 'parry_core' : 'ice_wave';
    case 4: // Forge Colossus: quake + vent pulse, molten mortar rain, slag parry orb in phase 2+
      if (phase >= 2 && cycle % 4 === 3) return 'parry_core';
      return cycle % 2 === 1 ? 'mortar_rain' : 'claw_slam';
    case 5: // Archon Warden: blink ring with parry orbs, true beam
      return cycle % 2 === 1 ? 'teleport_ring' : 'laser_sweep';
    default: // Stage 6 Omega Citadel: the full gauntlet once the shield drops
      return (['claw_slam', 'mortar_rain', 'laser_sweep', 'parry_core'] as const)[cycle % 4]!;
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
  // Stage-specific base motion when not charging/teleporting/diving.
  if (e.attackKind !== 'rail_charge' && e.attackKind !== 'dive_swoop') {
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
        if (world.stageId === 4) {
          // Forge Quake: the slam pulses the arena flame vents for ~2s,
          // and every second quake leaves the Colossus steaming —
          // an overheat punish window.
          world.bossVentPulseTicks = 120;
          e.attackStage++;
          if (e.attackStage % 2 === 0) e.vulnerableTicks = Math.max(e.vulnerableTicks, 110);
        }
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
      // 24 ticks telegraph, then a TRUE continuous beam at head height:
      // standing players are clipped, crouching players and players on
      // upper platforms pass under/over it. The band is the hitbox.
      if (e.attackTicks > 20) {
        e.telegraphTicks = e.attackTicks - 20;
      } else {
        e.telegraphTicks = 0;
        const band = laserBeamBand(world);
        const muzzleX = e.pos.x + e.w / 2;
        const x0 = e.facing < 0 ? world.camera.x - 60 : muzzleX;
        const x1 = e.facing < 0 ? muzzleX : world.camera.x + world.camera.w + 60;
        for (const p of world.players) {
          if (!p.alive || p.locomotion.kind === 'downed') continue;
          const hb = { x: p.pos.x + 10, y: p.pos.y + 13, w: 12, h: 22 };
          if (p.locomotion.kind === 'crouch') { hb.y = p.pos.y + 17; hb.h = 14; }
          const hit = hb.x < x1 && hb.x + hb.w > x0 && hb.y < band.y + band.half && hb.y + hb.h > band.y - band.half;
          if (hit) damagePlayer(world, p, 1);
        }
      }
    } else if (e.attackKind === 'dive_swoop') {
      // 20 ticks telegraph (renderer draws the dive line), then a fast
      // diagonal crossing to the far side of the arena, low.
      if (e.attackTicks > 36) {
        e.telegraphTicks = e.attackTicks - 36;
      } else {
        e.telegraphTicks = 0;
        if (e.attackTicks === 36) {
          const t = diveTargetFor(world, e);
          e.vel.x = (t.x - e.pos.x) / 36;
          e.vel.y = (t.y - e.pos.y) / 36;
        }
        e.pos.x += e.vel.x;
        e.pos.y += e.vel.y;
      }
    } else if (e.attackKind === 'teleport_ring') {
      if (e.attackTicks === 24) {
        // Blink to opposite side of boss arena and unleash an 8-way/12-way ring.
        const arenaCenter = world.camera.x + world.camera.w * 0.55;
        e.spawnX = e.pos.x > arenaCenter ? world.camera.x + 160 : world.camera.x + world.camera.w - 190;
        e.pos.x = e.spawnX;
        e.prevPos.x = e.pos.x;
        fireRadialRing(world, e, e.phase >= 2 ? 10 : 8, 280, world.tick * 0.05);
        // Parry-core orbs mixed in: returning one stuns the Warden.
        const orbs = e.phase >= 2 ? 3 : 2;
        for (let i = 0; i < orbs; i++) fireParryCore(world, e, target, (i - (orbs - 1) / 2) * 0.16);
      }
    }
    if (e.attackTicks === 0) {
      const finished = e.attackKind;
      e.attackKind = 'idle';
      e.telegraphTicks = 0;
      if (finished === 'rail_charge' && world.stageId === 2) {
        if (e.phase >= 2 && e.attackStage === 0) {
          // Phase 2+: the Dreadnought comes back for a second pass.
          e.attackStage = 1;
          e.attackKind = 'rail_charge';
          e.attackTicks = 90;
          e.telegraphTicks = 24;
        } else {
          // Boiler overheat: the punish window after a full charge cycle.
          e.attackStage = 0;
          e.vulnerableTicks = Math.max(e.vulnerableTicks, 120);
        }
      }
      if (finished === 'dive_swoop') {
        e.vel.x = 0; e.vel.y = 0;
        e.fireCooldownTicks = Math.max(e.fireCooldownTicks, 55); // hover recovery
      }
    }
    return;
  }

  // Overheat/stun punish window: the boss cannot start new attacks
  // (in-flight attack states above still resolve physically).
  if (e.vulnerableTicks > 0) return;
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
      fireFan(world, e, target, 330, 4 + e.phase, 0.22, 'ice_shard');
      e.attackKind = 'idle';
      break;
    case 'parry_core':
      fireParryCore(world, e, target);
      e.attackKind = 'idle';
      break;
    case 'dive_swoop':
      e.attackTicks = 56;
      e.telegraphTicks = 20;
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
