// Complete 6-stage handcrafted arcade campaign.
// Each stage has a distinct biome palette, weather, bespoke boss AI, and
// stage-specific mechanics (moving freight lifts, crumbling bridges, laser grids,
// shield troopers, jetpack drones, and flamethrowers).
import {
  GROUND_Y,
  STAGE1_CHECKPOINTS,
  STAGE1_ENEMIES,
  STAGE1_LENGTH,
  STAGE1_PICKUPS,
  STAGE1_PLATFORMS,
  type EnemySpawn,
  type PickupSpawn,
} from './stage1';
import type { Aabb, Platform } from '../sim/types';

export type WeatherKind = 'rain' | 'sparks' | 'snow' | 'ash';

export interface StageTheme {
  readonly sky: number;
  readonly bgFar: number;
  readonly bgMid: number;
  readonly platSolid: number;
  readonly platOneWay: number;
  readonly edgeSolid: number;
  readonly edgeOneWay: number;
  readonly weather: WeatherKind;
  readonly weatherColor: number;
}

export interface HazardSpawn {
  readonly kind: 'laser_grid' | 'flame_vent';
  readonly rect: Aabb;
  readonly periodTicks: number;
  readonly activeTicks: number;
  readonly phaseOffset: number;
  readonly bossSynced?: boolean;
  readonly phase2Only?: boolean;
}

export interface StageDef {
  readonly id: number;
  readonly name: string;
  readonly subtitle: string;
  readonly minibossName: string;
  readonly bossName: string;
  readonly length: number;
  readonly groundY: number;
  readonly bossHpBonus: number;
  readonly platforms: readonly Platform[];
  readonly hazards?: readonly HazardSpawn[];
  readonly enemies: readonly EnemySpawn[];
  readonly pickups: readonly PickupSpawn[];
  readonly checkpoints: readonly number[];
  readonly theme: StageTheme;
}

const G = GROUND_Y;
const CRUMBLE = { state: 'solid' as const, ticksLeft: 0 };

export const STAGES: readonly StageDef[] = [
  {
    id: 1,
    name: 'CRIMSON DOCKYARD',
    subtitle: 'Rain-slicked harbor gantry — Claw Slam & Sweeping Beam Leviathan.',
    minibossName: 'HARBOUR GUARDIAN',
    bossName: 'DOCKYARD LEVIATHAN',
    length: STAGE1_LENGTH,
    groundY: G,
    bossHpBonus: 0,
    platforms: STAGE1_PLATFORMS,
    enemies: STAGE1_ENEMIES,
    pickups: STAGE1_PICKUPS,
    checkpoints: STAGE1_CHECKPOINTS,
    theme: {
      sky: 0x141a24, bgFar: 0x1b2434, bgMid: 0x232f42,
      platSolid: 0x39434f, platOneWay: 0x3d4a5c,
      edgeSolid: 0x9fd8e8, edgeOneWay: 0x22d3ee,
      weather: 'rain', weatherColor: 0x9fd8e8,
    },
  },
  {
    id: 2,
    name: 'ORBITAL FREIGHTLINE',
    subtitle: 'Moving freight cars, jetpack drones, and the charging Rail Dreadnought.',
    minibossName: 'CARGO SENTINEL',
    bossName: 'RAIL DREADNOUGHT',
    length: 4400,
    groundY: G,
    bossHpBonus: 30,
    platforms: [
      { rect: { x: -100, y: G, w: 4600, h: 80 }, oneWay: false },
      { rect: { x: 680, y: 396, w: 220, h: 14 }, oneWay: true, motion: { axis: 'x', range: 70, speed: 1.5, originX: 680, originY: 396, dx: 0, dy: 0 } },
      { rect: { x: 1080, y: 318, w: 240, h: 14 }, oneWay: true },
      { rect: { x: 1460, y: 396, w: 220, h: 14 }, oneWay: true, motion: { axis: 'x', range: 85, speed: 1.8, originX: 1460, originY: 396, dx: 0, dy: 0 } },
      { rect: { x: 1860, y: 304, w: 240, h: 14 }, oneWay: true },
      { rect: { x: 2220, y: 386, w: 260, h: 14 }, oneWay: true },
      { rect: { x: 3340, y: 384, w: 240, h: 14 }, oneWay: true },
      { rect: { x: 3760, y: 312, w: 220, h: 14 }, oneWay: true },
      { rect: { x: 4060, y: 348, w: 230, h: 14 }, oneWay: true },
      { rect: { x: 940, y: 432, w: 48, h: 48 }, oneWay: false },
      { rect: { x: 2050, y: 432, w: 48, h: 48 }, oneWay: false },
    ],
    enemies: [
      { kind: 'runner', x: 560, y: G - 36 },
      { kind: 'shield_trooper', x: 820, y: G - 46 },
      { kind: 'jetpack_drone', x: 1180, y: 210 },
      { kind: 'turret', x: 1140, y: 318 - 30 },
      { kind: 'shield_trooper', x: 1580, y: G - 46 },
      { kind: 'jetpack_drone', x: 1920, y: 200 },
      { kind: 'sniper', x: 1960, y: 304 - 44 },
      { kind: 'rifleman', x: 2140, y: G - 44 },
      { kind: 'shield_trooper', x: 2680, y: G - 46 },
      { kind: 'rifleman', x: 2790, y: G - 44 },
      { kind: 'jetpack_drone', x: 2920, y: 210 },
      { kind: 'jetpack_drone', x: 3040, y: 230 },
      { kind: 'boss', x: 3920, y: G - 110 },
    ],
    pickups: [
      { weapon: 'laser', x: 480, y: G - 26, paired: true },
      { weapon: 'spread', x: 1140, y: 318 - 26, paired: true },
      { weapon: 'arc', x: 2320, y: 386 - 26, paired: true },
      { weapon: 'laser', x: 3380, y: 384 - 26, paired: true },
    ],
    checkpoints: [2420, 3280],
    theme: {
      sky: 0x111629, bgFar: 0x1a2240, bgMid: 0x263156,
      platSolid: 0x3b4259, platOneWay: 0x454f6b,
      edgeSolid: 0xa5b4fc, edgeOneWay: 0x60a5fa,
      weather: 'sparks', weatherColor: 0xfbbf24,
    },
  },
  {
    id: 3,
    name: 'SUB-ZERO RELAY',
    subtitle: 'Crumbling ice bridges, aerial drone ambushes, and the swooping Cryo Valkyrie.',
    minibossName: 'FROST AEGIS',
    bossName: 'CRYO VALKYRIE',
    length: 4500,
    groundY: G,
    bossHpBonus: 55,
    platforms: [
      { rect: { x: -100, y: G, w: 4700, h: 80 }, oneWay: false },
      { rect: { x: 700, y: 390, w: 200, h: 14 }, oneWay: true, crumble: { ...CRUMBLE } },
      { rect: { x: 1020, y: 300, w: 200, h: 14 }, oneWay: true, crumble: { ...CRUMBLE } },
      { rect: { x: 1360, y: 228, w: 220, h: 14 }, oneWay: true },
      { rect: { x: 1700, y: 310, w: 220, h: 14 }, oneWay: true, crumble: { ...CRUMBLE } },
      { rect: { x: 2040, y: 392, w: 240, h: 14 }, oneWay: true },
      { rect: { x: 3440, y: 378, w: 200, h: 14 }, oneWay: true },
      { rect: { x: 3780, y: 300, w: 200, h: 14 }, oneWay: true },
      { rect: { x: 1180, y: 432, w: 48, h: 48 }, oneWay: false },
      { rect: { x: 2340, y: 432, w: 48, h: 48 }, oneWay: false },
    ],
    enemies: [
      { kind: 'rifleman', x: 640, y: G - 44 },
      { kind: 'sniper', x: 820, y: 390 - 44 },
      { kind: 'jetpack_drone', x: 1100, y: 190 },
      { kind: 'sniper', x: 1480, y: 228 - 44 },
      { kind: 'shield_trooper', x: 1760, y: G - 46 },
      { kind: 'jetpack_drone', x: 1920, y: 210 },
      { kind: 'rifleman', x: 2140, y: 392 - 44 },
      { kind: 'sniper', x: 2240, y: G - 44 },
      { kind: 'jetpack_drone', x: 2740, y: 200 },
      { kind: 'sniper', x: 2860, y: G - 44 },
      { kind: 'jetpack_drone', x: 2960, y: 245 },
      { kind: 'jetpack_drone', x: 3140, y: 210 },
      { kind: 'sniper', x: 3500, y: 378 - 44 },
      { kind: 'jetpack_drone', x: 3620, y: 210 },
      { kind: 'rifleman', x: 3720, y: G - 44 },
      { kind: 'boss', x: 4020, y: G - 110 },
    ],
    pickups: [
      { weapon: 'spread', x: 520, y: G - 26, paired: true },
      { weapon: 'arc', x: 1440, y: 228 - 26, paired: true },
      { weapon: 'laser', x: 2120, y: 392 - 26, paired: true },
      { weapon: 'spread', x: 3480, y: 378 - 26, paired: true },
    ],
    checkpoints: [2480, 3360],
    theme: {
      sky: 0x0f1c24, bgFar: 0x172b36, bgMid: 0x223e4d,
      platSolid: 0x3b5361, platOneWay: 0x476678,
      edgeSolid: 0xe0f2fe, edgeOneWay: 0x38bdf8,
      weather: 'snow', weatherColor: 0xe0f2fe,
    },
  },
  {
    id: 4,
    name: 'SLAG FOUNDRY',
    subtitle: 'Timed flame vents, smelter lifts, and the Forge Colossus. A new weapon debuts here: FLAME.',
    minibossName: 'CRUCIBLE MECH',
    bossName: 'FORGE COLOSSUS',
    length: 4600,
    groundY: G,
    bossHpBonus: 80,
    platforms: [
      { rect: { x: -100, y: G, w: 4800, h: 80 }, oneWay: false },
      { rect: { x: 680, y: 360, w: 180, h: 14 }, oneWay: true, motion: { axis: 'y', range: 58, speed: 1.7, originX: 680, originY: 360, dx: 0, dy: 0 } },
      { rect: { x: 1020, y: 312, w: 260, h: 14 }, oneWay: true },
      { rect: { x: 1440, y: 360, w: 180, h: 14 }, oneWay: true, motion: { axis: 'y', range: 64, speed: 1.9, originX: 1440, originY: 360, dx: 0, dy: 0 } },
      { rect: { x: 1780, y: 312, w: 260, h: 14 }, oneWay: true },
      { rect: { x: 2180, y: 396, w: 240, h: 14 }, oneWay: true },
      { rect: { x: 3500, y: 382, w: 240, h: 14 }, oneWay: true },
      { rect: { x: 3900, y: 382, w: 220, h: 14 }, oneWay: true },
      { rect: { x: 880, y: 432, w: 48, h: 48 }, oneWay: false },
      { rect: { x: 1680, y: 432, w: 48, h: 48 }, oneWay: false },
      { rect: { x: 3680, y: 432, w: 48, h: 48 }, oneWay: false },
    ],
    hazards: [
      { kind: 'flame_vent', rect: { x: 700, y: 330, w: 34, h: 150 }, periodTicks: 170, activeTicks: 55, phaseOffset: 0 },
      { kind: 'flame_vent', rect: { x: 1980, y: 330, w: 34, h: 150 }, periodTicks: 170, activeTicks: 55, phaseOffset: 85 },
      { kind: 'flame_vent', rect: { x: 2620, y: 330, w: 34, h: 150 }, periodTicks: 160, activeTicks: 50, phaseOffset: 40 },
      { kind: 'flame_vent', rect: { x: 3380, y: 330, w: 34, h: 150 }, periodTicks: 170, activeTicks: 55, phaseOffset: 110 },
      { kind: 'flame_vent', rect: { x: 3980, y: 330, w: 34, h: 150 }, periodTicks: 170, activeTicks: 55, phaseOffset: 0, bossSynced: true },
      { kind: 'flame_vent', rect: { x: 4280, y: 330, w: 34, h: 150 }, periodTicks: 170, activeTicks: 55, phaseOffset: 0, bossSynced: true },
    ],
    enemies: [
      { kind: 'flamethrower', x: 820, y: G - 46 },
      { kind: 'turret', x: 1140, y: 312 - 30 },
      { kind: 'shield_trooper', x: 1320, y: G - 46 },
      { kind: 'flamethrower', x: 1620, y: G - 46 },
      { kind: 'turret', x: 1900, y: 312 - 30 },
      { kind: 'sniper', x: 2280, y: 396 - 44 },
      { kind: 'flamethrower', x: 2420, y: G - 46 },
      { kind: 'runner', x: 2740, y: G - 36 },
      { kind: 'flamethrower', x: 2860, y: G - 46 },
      { kind: 'shield_trooper', x: 2980, y: G - 46 },
      { kind: 'flamethrower', x: 3220, y: G - 46 },
      { kind: 'boss', x: 4100, y: G - 110 },
    ],
    pickups: [
      { weapon: 'arc', x: 520, y: G - 26, paired: true },
      { weapon: 'laser', x: 1100, y: 312 - 26, paired: true },
      { weapon: 'spread', x: 2260, y: 396 - 26, paired: true },
      { weapon: 'flame', x: 3060, y: G - 26, paired: true },
      { weapon: 'arc', x: 3560, y: 382 - 26, paired: true },
    ],
    checkpoints: [2560, 3440],
    theme: {
      sky: 0x1e1311, bgFar: 0x2e1c18, bgMid: 0x42261e,
      platSolid: 0x523932, platOneWay: 0x63453b,
      edgeSolid: 0xfdba74, edgeOneWay: 0xf97316,
      weather: 'ash', weatherColor: 0xfb923c,
    },
  },
  {
    id: 5,
    name: 'NEON SPIRE ASCENT',
    subtitle: 'Timed laser grids, shield units, and the blinking Archon Warden.',
    minibossName: 'SPIRE ENFORCER',
    bossName: 'ARCHON WARDEN',
    length: 4700,
    groundY: G,
    bossHpBonus: 105,
    platforms: [
      { rect: { x: -100, y: G, w: 4900, h: 80 }, oneWay: false },
      { rect: { x: 620, y: 390, w: 220, h: 14 }, oneWay: true },
      { rect: { x: 960, y: 340, w: 180, h: 14 }, oneWay: true, motion: { axis: 'y', range: 52, speed: 2.0, originX: 960, originY: 340, dx: 0, dy: 0 } },
      { rect: { x: 1280, y: 230, w: 240, h: 14 }, oneWay: true },
      { rect: { x: 1640, y: 304, w: 240, h: 14 }, oneWay: true, crumble: { ...CRUMBLE } },
      { rect: { x: 2020, y: 390, w: 260, h: 14 }, oneWay: true },
      { rect: { x: 3540, y: 380, w: 220, h: 14 }, oneWay: true },
      { rect: { x: 3900, y: 300, w: 220, h: 14 }, oneWay: true },
      { rect: { x: 1140, y: 432, w: 48, h: 48 }, oneWay: false },
      { rect: { x: 2360, y: 432, w: 48, h: 48 }, oneWay: false },
    ],
    hazards: [
      { kind: 'laser_grid', rect: { x: 880, y: 340, w: 12, h: 140 }, periodTicks: 150, activeTicks: 60, phaseOffset: 0 },
      { kind: 'laser_grid', rect: { x: 1940, y: 340, w: 12, h: 140 }, periodTicks: 150, activeTicks: 60, phaseOffset: 75 },
      { kind: 'laser_grid', rect: { x: 3200, y: 340, w: 12, h: 140 }, periodTicks: 140, activeTicks: 55, phaseOffset: 30 },
      { kind: 'laser_grid', rect: { x: 3980, y: 340, w: 12, h: 140 }, periodTicks: 150, activeTicks: 60, phaseOffset: 0, phase2Only: true },
      { kind: 'laser_grid', rect: { x: 4300, y: 340, w: 12, h: 140 }, periodTicks: 150, activeTicks: 60, phaseOffset: 75, phase2Only: true },
    ],
    enemies: [
      { kind: 'shield_trooper', x: 640, y: G - 46 },
      { kind: 'sniper', x: 740, y: 390 - 44 },
      { kind: 'jetpack_drone', x: 1120, y: 195 },
      { kind: 'sniper', x: 1420, y: 230 - 44 },
      { kind: 'flamethrower', x: 1640, y: G - 46 },
      { kind: 'jetpack_drone', x: 1920, y: 210 },
      { kind: 'sniper', x: 2180, y: 390 - 44 },
      { kind: 'shield_trooper', x: 2320, y: G - 46 },
      { kind: 'sniper', x: 2880, y: G - 44 },
      { kind: 'jetpack_drone', x: 3000, y: 200 },
      { kind: 'shield_trooper', x: 3080, y: G - 46 },
      { kind: 'sniper', x: 3320, y: G - 44 },
      { kind: 'boss', x: 4200, y: G - 110 },
    ],
    pickups: [
      { weapon: 'spread', x: 480, y: G - 26, paired: true },
      { weapon: 'laser', x: 1360, y: 230 - 26, paired: true },
      { weapon: 'arc', x: 2100, y: 390 - 26, paired: true },
      { weapon: 'flame', x: 3160, y: G - 26, paired: true },
      { weapon: 'laser', x: 3600, y: 380 - 26, paired: true },
    ],
    checkpoints: [2620, 3480],
    theme: {
      sky: 0x171024, bgFar: 0x241738, bgMid: 0x33204f,
      platSolid: 0x45355c, platOneWay: 0x553f73,
      edgeSolid: 0xf0abfc, edgeOneWay: 0xe879f9,
      weather: 'rain', weatherColor: 0xe879f9,
    },
  },
  {
    id: 6,
    name: 'AEGIS CORE',
    subtitle: 'Final gauntlet: every hazard and enemy type, no miniboss — straight through to Omega Citadel.',
    minibossName: 'AEGIS VANGUARD',
    bossName: 'OMEGA CITADEL',
    length: 4900,
    groundY: G,
    bossHpBonus: 140,
    platforms: [
      { rect: { x: -100, y: G, w: 5100, h: 80 }, oneWay: false },
      { rect: { x: 640, y: 392, w: 220, h: 14 }, oneWay: true, crumble: { ...CRUMBLE } },
      { rect: { x: 1000, y: 340, w: 180, h: 14 }, oneWay: true, motion: { axis: 'y', range: 56, speed: 2.0, originX: 1000, originY: 340, dx: 0, dy: 0 } },
      { rect: { x: 1340, y: 392, w: 220, h: 14 }, oneWay: true, motion: { axis: 'x', range: 70, speed: 1.8, originX: 1340, originY: 392, dx: 0, dy: 0 } },
      { rect: { x: 1700, y: 304, w: 240, h: 14 }, oneWay: true, crumble: { ...CRUMBLE } },
      { rect: { x: 2080, y: 232, w: 220, h: 14 }, oneWay: true },
      { rect: { x: 2420, y: 392, w: 240, h: 14 }, oneWay: true },
      { rect: { x: 3720, y: 380, w: 220, h: 14 }, oneWay: true },
      { rect: { x: 4080, y: 304, w: 220, h: 14 }, oneWay: true },
      { rect: { x: 880, y: 432, w: 48, h: 48 }, oneWay: false },
      { rect: { x: 1920, y: 432, w: 48, h: 48 }, oneWay: false },
      { rect: { x: 3920, y: 432, w: 48, h: 48 }, oneWay: false },
    ],
    hazards: [
      { kind: 'laser_grid', rect: { x: 1240, y: 340, w: 12, h: 140 }, periodTicks: 140, activeTicks: 55, phaseOffset: 0 },
      { kind: 'laser_grid', rect: { x: 2340, y: 340, w: 12, h: 140 }, periodTicks: 140, activeTicks: 55, phaseOffset: 70 },
      { kind: 'flame_vent', rect: { x: 760, y: 330, w: 34, h: 150 }, periodTicks: 170, activeTicks: 55, phaseOffset: 30 },
      { kind: 'flame_vent', rect: { x: 2860, y: 330, w: 34, h: 150 }, periodTicks: 160, activeTicks: 50, phaseOffset: 90 },
    ],
    enemies: [
      { kind: 'shield_trooper', x: 600, y: G - 46 },
      { kind: 'jetpack_drone', x: 820, y: 200 },
      { kind: 'sniper', x: 1120, y: G - 44 },
      { kind: 'flamethrower', x: 1480, y: G - 46 },
      { kind: 'turret', x: 1840, y: 304 - 30 },
      { kind: 'sniper', x: 2180, y: 232 - 44 },
      { kind: 'shield_trooper', x: 2520, y: G - 46 },
      { kind: 'jetpack_drone', x: 2620, y: 195 },
      { kind: 'shield_trooper', x: 2960, y: G - 46 },
      { kind: 'jetpack_drone', x: 3060, y: 195 },
      { kind: 'flamethrower', x: 3180, y: G - 46 },
      { kind: 'shield_trooper', x: 3300, y: G - 46 },
      { kind: 'flamethrower', x: 3420, y: G - 46 },
      { kind: 'sniper', x: 3560, y: G - 44 },
      { kind: 'citadel_turret', x: 4160, y: G - 36 },
      { kind: 'boss', x: 4380, y: G - 110 },
      { kind: 'citadel_turret', x: 4640, y: G - 36 },
    ],
    pickups: [
      { weapon: 'spread', x: 480, y: G - 26, paired: true },
      { weapon: 'laser', x: 1060, y: 280 - 26, paired: true },
      { weapon: 'arc', x: 2140, y: 232 - 26, paired: true },
      { weapon: 'flame', x: 3520, y: G - 26, paired: true },
      { weapon: 'spread', x: 3780, y: 380 - 26, paired: true },
    ],
    checkpoints: [2740, 3660],
    theme: {
      sky: 0x190e14, bgFar: 0x2b1620, bgMid: 0x3d1e2b,
      platSolid: 0x4f2e3a, platOneWay: 0x633948,
      edgeSolid: 0xfde047, edgeOneWay: 0xff4d2e,
      weather: 'sparks', weatherColor: 0xfde047,
    },
  },
];

export function getStage(stageId: number): StageDef {
  return STAGES[Math.max(0, Math.min(STAGES.length - 1, stageId - 1))]!;
}
