// Core simulation types. This file (and all of src/sim) imports NOTHING
// from pixi.js, the DOM, or audio APIs — headless separation is rule 1.
import type { WeaponId } from '../data/tuning';
import type { SimEvent } from './events';

export interface Vec { x: number; y: number }

export interface Aabb { x: number; y: number; w: number; h: number } // x,y = top-left

export type DifficultyMode = 'standard' | 'classic';
export type PlayerCount = 1 | 2 | 3 | 4;

// --- Concurrent player FSMs (rule 5: two discriminated unions, never n x m) ---
export type LocomotionState =
  | { kind: 'idle' }
  | { kind: 'run' }
  | { kind: 'jump'; rising: boolean }
  | { kind: 'crouch' }
  | { kind: 'dash'; ticksLeft: number }
  | { kind: 'drop_through'; ticksLeft: number }
  | { kind: 'downed'; ticksLeft: number };

export type CombatState =
  | { kind: 'ready' }
  | { kind: 'firing'; ticksLeft: number }
  | { kind: 'melee_deflect'; ticksLeft: number }
  | { kind: 'hitstun'; ticksLeft: number };

/** 8-directional aim, as a unit-ish vector snapped to 45° steps. */
export interface AimDir { x: number; y: number }

export interface PlayerInput {
  moveX: -1 | 0 | 1;
  moveY: -1 | 0 | 1; // -1 = up (aim up / jump context), 1 = down (crouch / drop)
  jumpHeld: boolean;
  jumpPressed: boolean;
  fireHeld: boolean;
  dashPressed: boolean;
  deflectPressed: boolean;
  aimLockHeld: boolean; // stand-and-aim lock: move input becomes aim input
  swapPressed: boolean;
  reviveHeld: boolean; // same as standing near partner; explicit for pads
}

export const NEUTRAL_INPUT: PlayerInput = {
  moveX: 0, moveY: 0, jumpHeld: false, jumpPressed: false, fireHeld: false,
  dashPressed: false, deflectPressed: false, aimLockHeld: false,
  swapPressed: false, reviveHeld: false,
};

export interface PlayerState {
  id: number;
  pos: Vec; prevPos: Vec;
  vel: Vec;
  facing: 1 | -1;
  aim: AimDir;
  locomotion: LocomotionState;
  combat: CombatState;
  hp: number;
  alive: boolean;
  grounded: boolean;
  coyoteTicks: number;
  jumpBufferTicks: number;
  jumpCutApplied: boolean;
  dashCooldownTicks: number;
  deflectCooldownTicks: number;
  fireCooldownTicks: number;
  invulnTicks: number; // dash i-frames, respawn, drop-pod
  weapons: [WeaponId, WeaponId | null]; // [primary, reserve]
  activeSlot: 0 | 1;
  offscreenTicks: number; // for co-op catch-up teleport
  reviveProgressTicks: number;
  respawnTicks: number; // counts down to checkpoint respawn when dead
  deathCheckpoint: number; // checkpoint index when this player died (co-op bleed-out gate)
  score: number;
  /** Visual sprite bounds are 32x48; the hurtbox is much smaller (see collision.ts). */
  spriteW: 32;
  spriteH: 48;
}

export type EnemyKind = 'runner' | 'rifleman' | 'turret' | 'sniper' | 'miniboss' | 'boss';

export interface EnemyState {
  id: number;
  kind: EnemyKind;
  pos: Vec; prevPos: Vec;
  vel: Vec;
  w: number; h: number;
  hp: number; maxHp: number;
  alive: boolean;
  facing: 1 | -1;
  fireCooldownTicks: number;
  visibleTicks: number; // ticks AABB has been inside camera viewport (300 ms gate)
  telegraphTicks: number; // sniper laser telegraph
  phase: number; // boss/miniboss phase, 1-based
  phaseTicks: number;
  spawnX: number;
  armored: boolean;
}

export interface Projectile {
  active: boolean;
  pos: Vec; prevPos: Vec;
  vel: Vec;
  damage: number;
  fromPlayer: boolean;
  ownerId: number; // player id or enemy id
  weapon: WeaponId | 'enemy';
  piercing: boolean;
  hitIds: number[]; // enemies already hit by this piercing shot (cleared on pool reuse)
  gravityScale: number;
  aoeRadius: number;
  lifeTicks: number;
  deflected: boolean;
}

export interface Pickup {
  id: number;
  pos: Vec;
  weapon: WeaponId;
  active: boolean;
  paired: boolean; // co-op paired spawn
}

export interface Platform {
  rect: Aabb;
  oneWay: boolean;
}

export interface CameraState { x: number; y: number; w: number; h: number }

export interface WorldState {
  stageId: number;
  tick: number;
  timeMs: number;
  mode: DifficultyMode;
  playerCount: PlayerCount;
  players: PlayerState[];
  enemies: EnemyState[];
  projectiles: Projectile[]; // pre-allocated pool
  pickups: Pickup[];
  platforms: Platform[];
  camera: CameraState;
  events: SimEvent[]; // per-tick queue, drained by render/audio each frame
  rngState: number;
  score: number;
  checkpointX: number;
  checkpointIndex: number;
  stageComplete: boolean;
  bossDefeated: boolean;
  gameOver: boolean;
  hitStopTicks: number;
  graceTicks: number; // spawn grace remaining; enemies hold while > 0
  shakeTicks: number;
  levelLength: number;
}

export function hurtboxSize(loco: LocomotionState['kind']): { w: number; h: number } {
  // Forgiving core hurtbox (spec): 12x22 standing, 14x14 jumping/crouching.
  if (loco === 'jump' || loco === 'crouch') return { w: 14, h: 14 };
  return { w: 12, h: 22 };
}
