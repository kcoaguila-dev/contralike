// Pre-allocated projectile pool (rule 4): zero allocation during play.
import { PROJECTILE_POOL_SIZE } from './constants';
import type { Projectile, ProjectileVisual } from './types';
import type { WeaponId } from '../data/tuning';

export function createProjectilePool(): Projectile[] {
  const pool: Projectile[] = [];
  for (let i = 0; i < PROJECTILE_POOL_SIZE; i++) {
    pool.push({
      active: false, pos: { x: 0, y: 0 }, prevPos: { x: 0, y: 0 }, vel: { x: 0, y: 0 },
      damage: 0, fromPlayer: true, ownerId: 0, weapon: 'blaster', piercing: false,
      gravityScale: 0, aoeRadius: 0, lifeTicks: 0, deflected: false, hitIds: [],
    });
  }
  return pool;
}

export interface SpawnOpts {
  x: number; y: number; vx: number; vy: number; damage: number;
  fromPlayer: boolean; ownerId: number; weapon: WeaponId | 'enemy';
  piercing?: boolean; gravityScale?: number; aoeRadius?: number; lifeTicks?: number;
  visual?: ProjectileVisual;
}

export function spawnProjectile(pool: Projectile[], o: SpawnOpts): Projectile | null {
  for (const p of pool) {
    if (p.active) continue;
    p.active = true;
    p.pos.x = o.x; p.pos.y = o.y; p.prevPos.x = o.x; p.prevPos.y = o.y;
    p.vel.x = o.vx; p.vel.y = o.vy;
    p.damage = o.damage; p.fromPlayer = o.fromPlayer; p.ownerId = o.ownerId;
    p.weapon = o.weapon; p.piercing = o.piercing ?? false;
    p.gravityScale = o.gravityScale ?? 0; p.aoeRadius = o.aoeRadius ?? 0;
    p.lifeTicks = o.lifeTicks ?? 240; p.deflected = false;
    if (o.visual) p.visual = o.visual; else delete p.visual; // pooled reuse must not leak the last shot's look
    p.hitIds.length = 0; // pooled slot reuse: forget the previous shot's hits
    return p;
  }
  return null; // pool exhausted: drop the shot, never allocate
}

export function countActive(pool: Projectile[]): number {
  let n = 0;
  for (const p of pool) if (p.active) n++;
  return n;
}
