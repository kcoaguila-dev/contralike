// PixiJS v8 sprite & horizontal strip loader for Gate 2/3 art.
// Forces nearest-neighbor scaling globally and per-texture, and fails soft
// to null so missing assets cleanly fall back to base sprites or greyboxes.
import { Assets, Rectangle, Texture, TextureStyle } from 'pixi.js';
import type { EnemyKind } from '../sim/types';

TextureStyle.defaultOptions.scaleMode = 'nearest';

export type SpriteName = 'p1' | 'p2' | EnemyKind | 'boss_2' | 'boss_3' | 'boss_4' | 'boss_5' | 'boss_6';
export type StripName = 'p1_run' | 'p2_run' | 'p1_jump' | 'p2_jump';

export interface SpriteSet {
  readonly base: Record<SpriteName, Texture | null>;
  readonly strips: Record<StripName, Texture[] | null>;
}

const FILES: Record<SpriteName, string> = {
  p1: 'p1.png',
  p2: 'p2.png',
  runner: 'runner.png',
  rifleman: 'rifleman.png',
  turret: 'turret.png',
  sniper: 'sniper.png',
  miniboss: 'miniboss.png',
  boss: 'boss.png',
  boss_2: 'boss_2.png',
  boss_3: 'boss_3.png',
  boss_4: 'boss_4.png',
  boss_5: 'boss_5.png',
  boss_6: 'boss_6.png',
};

const STRIPS: Record<StripName, { file: string; frameW: number; frameH: number }> = {
  p1_run: { file: 'p1_run.png', frameW: 32, frameH: 48 },
  p2_run: { file: 'p2_run.png', frameW: 32, frameH: 48 },
  p1_jump: { file: 'p1_jump.png', frameW: 32, frameH: 48 },
  p2_jump: { file: 'p2_jump.png', frameW: 32, frameH: 48 },
};

export async function loadSprites(): Promise<SpriteSet> {
  const baseUrl = `${import.meta.env.BASE_URL}assets/sprites/`;
  const base = {} as Record<SpriteName, Texture | null>;
  const strips = {} as Record<StripName, Texture[] | null>;

  await Promise.all([
    ...(Object.keys(FILES) as SpriteName[]).map(async (name) => {
      try {
        const tex = await Assets.load<Texture>(baseUrl + FILES[name]);
        tex.source.scaleMode = 'nearest';
        base[name] = tex;
      } catch {
        base[name] = null;
      }
    }),
    ...(Object.keys(STRIPS) as StripName[]).map(async (name) => {
      const spec = STRIPS[name];
      try {
        const tex = await Assets.load<Texture>(baseUrl + spec.file);
        tex.source.scaleMode = 'nearest';
        const count = Math.floor(tex.width / spec.frameW);
        if (count < 2) { strips[name] = null; return; }
        const frames: Texture[] = [];
        for (let i = 0; i < count; i++) {
          frames.push(new Texture({
            source: tex.source,
            frame: new Rectangle(i * spec.frameW, 0, spec.frameW, Math.min(spec.frameH, tex.height)),
          }));
        }
        strips[name] = frames;
      } catch {
        strips[name] = null;
      }
    }),
  ]);

  return { base, strips };
}
