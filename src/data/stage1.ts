// Stage 1 — "Crimson Dockyard" (signature color key: rain crimson + cyan).
// Handcrafted 4-beat structure (spec): intro -> multi-tier -> miniboss -> boss.
// No roguelike filler. Catwalks sit at 45° sightlines from ground cover.
import type { EnemyKind, Platform } from '../sim/types';
import type { WeaponId } from './tuning';

export interface EnemySpawn { kind: EnemyKind; x: number; y: number; form?: number }
export interface PickupSpawn { weapon: WeaponId; x: number; y: number; paired?: boolean }

export const STAGE1_LENGTH = 4300;
export const GROUND_Y = 480;

export const STAGE1_PLATFORMS: Platform[] = [
  { rect: { x: -100, y: GROUND_Y, w: STAGE1_LENGTH + 200, h: 80 }, oneWay: false },
  // Beat 2 catwalks (one-way, drop-through)
  { rect: { x: 980, y: 392, w: 260, h: 14 }, oneWay: true },
  { rect: { x: 1330, y: 304, w: 240, h: 14 }, oneWay: true },
  { rect: { x: 1660, y: 392, w: 260, h: 14 }, oneWay: true },
  { rect: { x: 1980, y: 304, w: 220, h: 14 }, oneWay: true },
  // Beat 3 elevated firing step
  { rect: { x: 2380, y: 396, w: 200, h: 14 }, oneWay: true },
  // Beat 4 boss-arena catwalks
  { rect: { x: 3420, y: 380, w: 220, h: 14 }, oneWay: true },
  { rect: { x: 3860, y: 380, w: 220, h: 14 }, oneWay: true },
  // Solid cover blocks (ground cover aligned to diagonal sightlines)
  { rect: { x: 760, y: 432, w: 48, h: 48 }, oneWay: false },
  { rect: { x: 1760, y: 432, w: 48, h: 48 }, oneWay: false },
  { rect: { x: 3560, y: 432, w: 48, h: 48 }, oneWay: false },
];

export const STAGE1_ENEMIES: EnemySpawn[] = [
  // Beat 1 — safe mechanic intro
  { kind: 'runner', x: 620, y: GROUND_Y - 36 },
  { kind: 'rifleman', x: 840, y: GROUND_Y - 44 },
  // Beat 2 — multi-tier combat
  { kind: 'turret', x: 1080, y: 392 - 30 },
  { kind: 'runner', x: 1250, y: GROUND_Y - 36 },
  { kind: 'sniper', x: 1490, y: 304 - 44 }, // perch at 45° from ground cover
  { kind: 'rifleman', x: 1720, y: GROUND_Y - 44 },
  { kind: 'turret', x: 2050, y: 304 - 30 },
  { kind: 'runner', x: 2150, y: GROUND_Y - 36 },
  // Beat 3 — dock ambush squad (no boss bar: the HUD bar is for real bosses)
  { kind: 'runner', x: 2560, y: GROUND_Y - 36 },
  { kind: 'rifleman', x: 2680, y: GROUND_Y - 44 },
  { kind: 'turret', x: 2790, y: GROUND_Y - 30 },
  { kind: 'rifleman', x: 2900, y: GROUND_Y - 44 },
  { kind: 'rifleman', x: 2950, y: GROUND_Y - 44 },
  // Beat 4 — boss
  { kind: 'boss', x: 3820, y: GROUND_Y - 110 },
];

export const STAGE1_PICKUPS: PickupSpawn[] = [
  { weapon: 'spread', x: 520, y: GROUND_Y - 26, paired: true },
  { weapon: 'laser', x: 1420, y: 304 - 26, paired: true },
  { weapon: 'arc', x: 2460, y: 396 - 26, paired: true },
  { weapon: 'spread', x: 3300, y: GROUND_Y - 26, paired: true },
];

/** Checkpoints sit immediately before the miniboss and the boss (spec). */
export const STAGE1_CHECKPOINTS: readonly number[] = [2380, 3220];
