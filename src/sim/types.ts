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
  moveY: -1 | 0 | 1;
  jumpHeld: boolean;
  jumpPressed: boolean;
  fireHeld: boolean;
  dashPressed: boolean;
  deflectPressed: boolean;
  aimLockHeld: boolean;
  swapPressed: boolean;
  reviveHeld: boolean;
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
  invulnTicks: number;
  weapons: [WeaponId, WeaponId | null];
  activeSlot: 0 | 1;
  offscreenTicks: number;
  reviveProgressTicks: number;
  respawnTicks: number;
  deathCheckpoint: number;
  score: number;
  spriteW: 32;
  spriteH: 48;
}

export type EnemyKind =
  | 'runner'
  | 'rifleman'
  | 'turret'
  | 'sniper'
  | 'shield_trooper'
  | 'jetpack_drone'
  | 'flamethrower'
  | 'miniboss'
  | 'citadel_turret'
  | 'boss';

export type BossAttackKind =
  | 'idle'
  | 'volley'
  | 'claw_slam'
  | 'rail_charge'
  | 'mortar_rain'
  | 'ice_wave'
  | 'teleport_ring'
  | 'laser_sweep'
  | 'parry_core'
  | 'dive_swoop'
  | 'mb_charge';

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
  visibleTicks: number; // 300 ms viewport firing gate
  telegraphTicks: number; // sniper / boss attack telegraph
  phase: number; // boss/miniboss phase, 1-based
  phaseTicks: number;
  vulnerableTicks: number; // overheat/stun punish window: no firing, 1.5x damage taken
  attackStage: number; // generic per-boss counter (charge passes, quake count)
  attackKind: BossAttackKind;
  form: number; // miniboss rematch form (1 = first fight, 2 = transformed rematch)
  attackTicks: number;
  attackCycle: number;
  spawnX: number;
  spawnY: number;
  armored: boolean;
}

export type ProjectileVisual = 'orb' | 'shockwave' | 'parry_core' | 'mortar' | 'ice_shard';

export interface Projectile {
  active: boolean;
  visual?: ProjectileVisual;
  pos: Vec; prevPos: Vec;
  vel: Vec;
  damage: number;
  fromPlayer: boolean;
  ownerId: number;
  weapon: WeaponId | 'enemy';
  piercing: boolean;
  hitIds: number[];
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
  paired: boolean;
}

export interface PlatformMotion {
  axis: 'x' | 'y';
  range: number;
  speed: number; // radians per second
  originX: number;
  originY: number;
  dx: number; // last tick delta
  dy: number;
}

export interface Platform {
  rect: Aabb;
  oneWay: boolean;
  motion?: PlatformMotion;
  crumble?: {
    state: 'solid' | 'shaking' | 'gone';
    ticksLeft: number;
  };
}

export interface Hazard {
  id: number;
  kind: 'laser_grid' | 'flame_vent';
  rect: Aabb;
  periodTicks: number;
  activeTicks: number;
  phaseOffset: number;
  bossSynced: boolean; // flame vents slaved to the stage boss's slam pulse
  phase2Only: boolean; // laser grids that only wake in boss phase 2+
  active: boolean;
  telegraphing: boolean;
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
  projectiles: Projectile[];
  pickups: Pickup[];
  platforms: Platform[];
  hazards: Hazard[];
  camera: CameraState;
  events: SimEvent[];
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
  bossVentPulseTicks: number; // Forge Colossus quake keeps arena vents lit
  levelLength: number;
}

export function hurtboxSize(loco: LocomotionState['kind']): { w: number; h: number } {
  if (loco === 'jump' || loco === 'crouch') return { w: 14, h: 14 };
  return { w: 12, h: 22 };
}
