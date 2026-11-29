// Pure fixed-60Hz turn-feel FX state (distance-driven run phase, 3-tick flip squash,
// smoothed lean, and skid dust). Zero PixiJS/DOM imports so it is directly testable.

import { TUNING } from '../data/tuning';

export interface DustPuff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  ticks: number;
  maxTicks: number;
}

export interface PlayerRenderFx {
  prevFacing: number;
  flipStartTick: number;
  dist: number;
  lastX: number;
  lean: number;
}

export function turnSquash(flipAge: number): { x: number; y: number } {
  if (flipAge === 0) return { x: 0.62, y: 1.12 };
  if (flipAge === 1) return { x: 0.85, y: 1.05 };
  if (flipAge === 2) return { x: 1.04, y: 0.98 };
  return { x: 1, y: 1 };
}

/** Fixed-60Hz update for renderer-only turn feel. Resets cleanly on stage restart or respawn. */
export function stepPlayerTurnFx(
  fx: PlayerRenderFx,
  stateTick: number,
  posX: number,
  facing: 1 | -1,
  velX: number,
  locoKind: string,
  downed: boolean,
  feetX = Math.round(posX + 16),
  feetY = 0,
): DustPuff[] {
  const spawned: DustPuff[] = [];
  const jumpedFar = Math.abs(posX - fx.lastX) > 64;
  if (stateTick < fx.flipStartTick || jumpedFar) {
    fx.flipStartTick = -99;
    fx.prevFacing = facing;
    fx.lastX = posX;
    fx.lean = 0;
  } else {
    fx.dist += Math.abs(posX - fx.lastX);
    fx.lastX = posX;
    if (facing !== fx.prevFacing) {
      const oldFacing = fx.prevFacing;
      fx.prevFacing = facing;
      fx.flipStartTick = stateTick;
      if (locoKind === 'run') {
        for (let i = 0; i < 5; i++) {
          spawned.push({
            x: feetX - oldFacing * 6,
            y: feetY - 2 - Math.random() * 3,
            vx: oldFacing * (0.5 + Math.random() * 1.1),
            vy: -(0.25 + Math.random() * 0.65),
            r: 1.6 + Math.random() * 1.8,
            ticks: 12 + Math.floor(Math.random() * 7),
            maxTicks: 18,
          });
        }
      }
    }
  }
  const flipAge = stateTick - fx.flipStartTick;
  const backLean = flipAge >= 0 && flipAge < 4 ? -facing * 0.075 * (1 - flipAge / 4) : 0;
  // velX arrives in px/second (TUNING.moveSpeed = 265, dash = 640) — it
  // must be normalized before scaling, or a normal run leans ~5.4 rad.
  const speedNorm = Math.max(-1, Math.min(1, velX / TUNING.moveSpeed));
  let leanTarget = downed ? 0 : speedNorm * 0.055 + backLean;
  leanTarget = Math.max(-0.14, Math.min(0.14, leanTarget));
  fx.lean += (leanTarget - fx.lean) * 0.4;
  return spawned;
}
