// PixiJS v8 sprite loading for Gate 2 art. Every texture is forced to
// nearest-neighbor so the pixel art stays crisp at any scale, and every
// file fails soft to `null` — the renderer then draws the Gate 1 greybox
// shape for that entity instead of crashing or showing a hole.
import { Assets, Texture, TextureStyle } from 'pixi.js';
import type { EnemyKind } from '../sim/types';

TextureStyle.defaultOptions.scaleMode = 'nearest';

export type SpriteName = 'p1' | 'p2' | EnemyKind;

export type SpriteSet = Record<SpriteName, Texture | null>;

const FILES: Record<SpriteName, string> = {
  p1: 'p1.png',
  p2: 'p2.png',
  runner: 'runner.png',
  rifleman: 'rifleman.png',
  turret: 'turret.png',
  sniper: 'sniper.png',
  miniboss: 'miniboss.png',
  boss: 'boss.png',
};

export async function loadSprites(): Promise<SpriteSet> {
  const base = `${import.meta.env.BASE_URL}assets/sprites/`;
  const out = {} as SpriteSet;
  await Promise.all(
    (Object.keys(FILES) as SpriteName[]).map(async (name) => {
      try {
        const tex = await Assets.load<Texture>(base + FILES[name]);
        tex.source.scaleMode = 'nearest';
        out[name] = tex;
      } catch {
        out[name] = null; // greybox fallback for this entity kind
      }
    }),
  );
  return out;
}
