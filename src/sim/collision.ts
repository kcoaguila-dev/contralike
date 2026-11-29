// AABB collision + platform resolution. Pure, allocation-free in hot paths.
import type { Aabb, Platform, PlayerState } from './types';
import { hurtboxSize } from './types';

export function aabbOverlap(a: Aabb, b: Aabb): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function pointInAabb(x: number, y: number, b: Aabb): boolean {
  return x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h;
}

/** Player damage AABB: centered on the torso, far smaller than the 32x48 sprite. */
export function playerHurtbox(p: PlayerState): Aabb {
  const { w, h } = hurtboxSize(p.locomotion.kind);
  const cx = p.pos.x + p.spriteW / 2;
  const cy = p.pos.y + p.spriteH / 2;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

/** Full body AABB used for platform physics (feet at pos.y + spriteH). */
export function playerBody(p: PlayerState): Aabb {
  return { x: p.pos.x + 6, y: p.pos.y, w: p.spriteW - 12, h: p.spriteH };
}

export function enemyAabb(e: { pos: { x: number; y: number }; w: number; h: number }): Aabb {
  return { x: e.pos.x, y: e.pos.y, w: e.w, h: e.h };
}

/**
 * Move a body vertically and resolve against platforms.
 * One-way platforms only collide when falling and feet were above the top
 * last tick, and are skipped entirely while dropThroughTicks > 0.
 */
export function resolveVertical(
  body: Aabb, prevFeetY: number, velY: number, platforms: Platform[], dropThrough: boolean,
): { grounded: boolean; y: number } {
  let y = body.y;
  let grounded = false;
  const feet = y + body.h;
  for (const plat of platforms) {
    const r = plat.rect;
    const overlapX = body.x < r.x + r.w && body.x + body.w > r.x;
    if (!overlapX) continue;
    if (velY >= 0 && feet >= r.y && feet <= r.y + Math.max(14, velY / 60 + 2)) {
      if (plat.oneWay && (dropThrough || prevFeetY > r.y + 1)) continue;
      y = r.y - body.h;
      grounded = true;
    } else if (!plat.oneWay && velY < 0) {
      const head = y;
      if (head <= r.y + r.h && head >= r.y + r.h - Math.max(14, -velY / 60 + 2)) {
        y = r.y + r.h;
      }
    }
  }
  return { grounded, y };
}

export function resolveHorizontal(body: Aabb, platforms: Platform[]): number {
  let x = body.x;
  for (const plat of platforms) {
    if (plat.oneWay) continue;
    const r = plat.rect;
    const overlapY = body.y < r.y + r.h && body.y + body.h > r.y;
    if (!overlapY) continue;
    if (x + body.w > r.x && x < r.x + r.w) {
      // Push out along the smaller penetration side.
      const pushLeft = x + body.w - r.x;
      const pushRight = r.x + r.w - x;
      x = pushLeft < pushRight ? r.x - body.w : r.x + r.w;
    }
  }
  return x;
}
