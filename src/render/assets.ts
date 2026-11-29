// PixiJS v8 sprite, enemy/boss animation strip, and biome parallax/tileset loader.
import { Assets, Rectangle, Texture, TextureStyle } from 'pixi.js';
import type { EnemyKind } from '../sim/types';

TextureStyle.defaultOptions.scaleMode = 'nearest';

export type EnemySpriteKey = EnemyKind | 'boss_2' | 'boss_3' | 'boss_4' | 'boss_5' | 'boss_6';
export type PickupSpriteName = 'pickup_blaster' | 'pickup_spread' | 'pickup_laser' | 'pickup_arc' | 'pickup_flame';
export type FxSpriteName = 'flame_vent' | 'revive_beacon' | 'drop_pod' | 'fx_mortar' | 'fx_ice_shard';
export type SpriteName = 'p1' | 'p2' | EnemySpriteKey | PickupSpriteName | FxSpriteName;
export type StripName = 'p1_run' | 'p2_run' | 'p1_jump' | 'p2_jump' | 'flame_jet' | 'fx_shockwave' | 'fx_parry_core';

export interface BiomeTileTextures {
  readonly groundTop: Texture;
  readonly groundFill: Texture;
  readonly oneWay: Texture;
  readonly moving: Texture;
  readonly crumble: Texture;
  readonly crate: Texture;
}

export interface BiomeAssets {
  readonly bgFar: Texture | null;
  readonly bgMid: Texture | null;
  readonly tiles: BiomeTileTextures | null;
}

export interface SpriteSet {
  readonly base: Record<SpriteName, Texture | null>;
  readonly strips: Record<StripName, Texture[] | null>;
  readonly enemyAnim: Record<EnemySpriteKey, Texture[] | null>;
  readonly enemyDeath: Record<EnemySpriteKey, Texture[] | null>;
  readonly biomes: Record<number, BiomeAssets>;
}

const FILES: Record<SpriteName, string> = {
  p1: 'p1.png',
  p2: 'p2.png',
  runner: 'runner.png',
  rifleman: 'rifleman.png',
  turret: 'turret.png',
  sniper: 'sniper.png',
  shield_trooper: 'shield_trooper.png',
  jetpack_drone: 'jetpack_drone.png',
  flamethrower: 'flamethrower.png',
  miniboss: 'miniboss.png',
  boss: 'boss.png',
  boss_2: 'boss_2.png',
  boss_3: 'boss_3.png',
  boss_4: 'boss_4.png',
  boss_5: 'boss_5.png',
  boss_6: 'boss_6.png',
  pickup_blaster: 'pickup_blaster.png',
  pickup_spread: 'pickup_spread.png',
  pickup_laser: 'pickup_laser.png',
  pickup_arc: 'pickup_arc.png',
  pickup_flame: 'pickup_flame.png',
  flame_vent: 'flame_vent.png',
  revive_beacon: 'revive_beacon.png',
  drop_pod: 'drop_pod.png',
  fx_mortar: 'fx_mortar.png',
  fx_ice_shard: 'fx_ice_shard.png',
  citadel_turret: 'citadel_turret.png',
};

const STRIPS: Record<StripName, { file: string; frameW: number; frameH: number }> = {
  p1_run: { file: 'p1_run.png', frameW: 32, frameH: 48 },
  p2_run: { file: 'p2_run.png', frameW: 32, frameH: 48 },
  p1_jump: { file: 'p1_jump.png', frameW: 32, frameH: 48 },
  p2_jump: { file: 'p2_jump.png', frameW: 32, frameH: 48 },
  flame_jet: { file: 'flame_jet.png', frameW: 32, frameH: 32 },
  fx_shockwave: { file: 'fx_shockwave.png', frameW: 28, frameH: 24 },
  fx_parry_core: { file: 'fx_parry_core.png', frameW: 20, frameH: 20 },
};

const ENEMY_STRIP_SPECS: Record<EnemySpriteKey, { frameW: number; frameH: number }> = {
  runner: { frameW: 30, frameH: 36 },
  rifleman: { frameW: 30, frameH: 44 },
  turret: { frameW: 34, frameH: 30 },
  sniper: { frameW: 30, frameH: 44 },
  shield_trooper: { frameW: 36, frameH: 46 },
  jetpack_drone: { frameW: 38, frameH: 32 },
  flamethrower: { frameW: 38, frameH: 46 },
  miniboss: { frameW: 76, frameH: 84 },
  boss: { frameW: 110, frameH: 110 },
  boss_2: { frameW: 110, frameH: 110 },
  boss_3: { frameW: 110, frameH: 110 },
  boss_4: { frameW: 110, frameH: 110 },
  boss_5: { frameW: 110, frameH: 110 },
  boss_6: { frameW: 110, frameH: 110 },
  citadel_turret: { frameW: 40, frameH: 36 },
};

async function loadHorizontalStrip(url: string, frameW: number, frameH: number): Promise<Texture[] | null> {
  try {
    const tex = await Assets.load<Texture>(url);
    tex.source.scaleMode = 'nearest';
    const count = Math.floor(tex.width / frameW);
    if (count < 2) return null;
    const frames: Texture[] = [];
    for (let i = 0; i < count; i++) {
      frames.push(new Texture({
        source: tex.source,
        frame: new Rectangle(i * frameW, 0, frameW, Math.min(frameH, tex.height)),
      }));
    }
    return frames;
  } catch {
    return null;
  }
}

async function loadOptionalTexture(url: string): Promise<Texture | null> {
  try {
    const tex = await Assets.load<Texture>(url);
    tex.source.scaleMode = 'nearest';
    return tex;
  } catch {
    return null;
  }
}

function sliceBiomeTiles(atlas: Texture): BiomeTileTextures {
  const src = atlas.source;
  const sub = (x: number, y: number, w: number, h: number) =>
    new Texture({ source: src, frame: new Rectangle(x, y, w, h) });
  return {
    groundTop: sub(0, 0, 32, 32),
    groundFill: sub(32, 0, 32, 32),
    oneWay: sub(64, 0, 32, 14),
    moving: sub(96, 0, 32, 14),
    crumble: sub(0, 32, 32, 14),
    crate: sub(32, 32, 32, 32),
  };
}

export async function loadSprites(): Promise<SpriteSet> {
  const spriteUrl = `${import.meta.env.BASE_URL}assets/sprites/`;
  const biomeUrl = `${import.meta.env.BASE_URL}assets/biomes/`;

  const base = {} as Record<SpriteName, Texture | null>;
  const strips = {} as Record<StripName, Texture[] | null>;
  const enemyAnim = {} as Record<EnemySpriteKey, Texture[] | null>;
  const enemyDeath = {} as Record<EnemySpriteKey, Texture[] | null>;
  const biomes: Record<number, BiomeAssets> = {};

  const enemyKeys = Object.keys(ENEMY_STRIP_SPECS) as EnemySpriteKey[];
  const stageIds = [1, 2, 3, 4, 5, 6] as const;

  await Promise.all([
    ...(Object.keys(FILES) as SpriteName[]).map(async (name) => {
      base[name] = await loadOptionalTexture(spriteUrl + FILES[name]);
    }),
    ...(Object.keys(STRIPS) as StripName[]).map(async (name) => {
      const spec = STRIPS[name];
      strips[name] = await loadHorizontalStrip(spriteUrl + spec.file, spec.frameW, spec.frameH);
    }),
    ...enemyKeys.map(async (key) => {
      const spec = ENEMY_STRIP_SPECS[key];
      const [anim, death] = await Promise.all([
        loadHorizontalStrip(`${spriteUrl}${key}_anim.png`, spec.frameW, spec.frameH),
        loadHorizontalStrip(`${spriteUrl}${key}_death.png`, spec.frameW, spec.frameH),
      ]);
      enemyAnim[key] = anim;
      enemyDeath[key] = death;
    }),
    ...stageIds.map(async (sid) => {
      const [bgFar, bgMid, atlas] = await Promise.all([
        loadOptionalTexture(`${biomeUrl}bg_far_s${sid}.png`),
        loadOptionalTexture(`${biomeUrl}bg_mid_s${sid}.png`),
        loadOptionalTexture(`${biomeUrl}tiles_s${sid}.png`),
      ]);
      biomes[sid] = {
        bgFar,
        bgMid,
        tiles: atlas ? sliceBiomeTiles(atlas) : null,
      };
    }),
  ]);

  return { base, strips, enemyAnim, enemyDeath, biomes };
}
