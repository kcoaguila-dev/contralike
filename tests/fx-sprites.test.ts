// WP1.2 asset sanity: the generated FX sprites exist on disk with the
// exact native dimensions the renderer pools assume, and assets.ts
// registers every one of them (a missing registration would silently
// fall back to procedural drawing).
import { describe, expect, it } from 'vitest';
// @ts-expect-error — the project's tsconfig intentionally ships without
// @types/node; vitest resolves node:fs at runtime. Used only to read the
// generated PNG headers and the assets registry from disk.
import { readFileSync } from 'node:fs';

function pngSize(rel: string): { w: number; h: number } {
  const buf = readFileSync(new URL(`../${rel}`, import.meta.url));
  expect(buf.subarray(1, 4).toString('ascii')).toBe('PNG');
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
}

describe('WP1.2 FX sprites', () => {
  it('flame vent grate is 32x12', () => {
    expect(pngSize('public/assets/sprites/flame_vent.png')).toEqual({ w: 32, h: 12 });
  });
  it('flame jet strip is two 32x32 frames', () => {
    expect(pngSize('public/assets/sprites/flame_jet.png')).toEqual({ w: 64, h: 32 });
  });
  it('revive beacon is 24x24', () => {
    expect(pngSize('public/assets/sprites/revive_beacon.png')).toEqual({ w: 24, h: 24 });
  });
  it('drop pod is 36x48', () => {
    expect(pngSize('public/assets/sprites/drop_pod.png')).toEqual({ w: 36, h: 48 });
  });
  it('assets.ts registers all four FX sprites', () => {
    const src = readFileSync(new URL('../src/render/assets.ts', import.meta.url), 'utf8');
    expect(src).toContain("flame_vent: 'flame_vent.png'");
    expect(src).toContain("revive_beacon: 'revive_beacon.png'");
    expect(src).toContain("drop_pod: 'drop_pod.png'");
    expect(src).toContain("flame_jet: { file: 'flame_jet.png', frameW: 32, frameH: 32 }");
  });
});
