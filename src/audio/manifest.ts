// Optional external audio asset manifest (MP3/OGG BGM & layered foley SFX)
// with silent 404-safe probing and zero-dependency Web Audio fallback.

export type BgmTrack = 'none' | 'title' | 'stage' | 'boss' | 'victory';

export type SfxId =
  | 'blaster'
  | 'spread'
  | 'laser'
  | 'arc'
  | 'enemy_fire'
  | 'hit'
  | 'kill'
  | 'boss_kill'
  | 'parry'
  | 'player_hit'
  | 'player_downed'
  | 'player_revived'
  | 'pickup'
  | 'boss_phase'
  | 'checkpoint'
  | 'stage_complete';

export const ALL_SFX_IDS: readonly SfxId[] = [
  'blaster',
  'spread',
  'laser',
  'arc',
  'enemy_fire',
  'hit',
  'kill',
  'boss_kill',
  'parry',
  'player_hit',
  'player_downed',
  'player_revived',
  'pickup',
  'boss_phase',
  'checkpoint',
  'stage_complete',
];

function normalizeBase(baseUrl: string): string {
  return baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
}

/**
 * Candidate URLs for optional BGM files in priority order.
 * Per-stage overrides (e.g. stage_2.ogg / boss_3.mp3) take precedence over
 * generic track files (stage.ogg / boss.mp3).
 */
export function bgmCandidateUrls(baseUrl: string, track: Exclude<BgmTrack, 'none'>, stageId?: number): string[] {
  const root = `${normalizeBase(baseUrl)}assets/audio/bgm/`;
  const urls: string[] = [];
  if ((track === 'stage' || track === 'boss') && stageId !== undefined && stageId >= 1 && stageId <= 6) {
    urls.push(`${root}${track}_${stageId}.ogg`, `${root}${track}_${stageId}.mp3`);
  }
  urls.push(`${root}${track}.ogg`, `${root}${track}.mp3`);
  return urls;
}

/** Candidate URLs for optional layered foley SFX files in priority order. */
export function sfxCandidateUrls(baseUrl: string, id: SfxId): string[] {
  const root = `${normalizeBase(baseUrl)}assets/audio/sfx/`;
  return [`${root}${id}.ogg`, `${root}${id}.mp3`, `${root}${id}.wav`];
}

/**
 * Probes candidate audio URLs and decodes the first available audio file.
 * Returns null cleanly when running headless or when no external file is present.
 */
export async function loadFirstAvailableBuffer(
  ctx: AudioContext,
  urls: readonly string[],
): Promise<AudioBuffer | null> {
  if (typeof fetch === 'undefined') return null;
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const ct = res.headers.get('content-type') ?? '';
      // Reject SPA HTML fallback responses (e.g. Vite dev server or GitHub Pages 404 HTML).
      if (ct.includes('text/html')) continue;
      const arr = await res.arrayBuffer();
      if (arr.byteLength < 64) continue;
      const decoded = await ctx.decodeAudioData(arr.slice(0));
      return decoded;
    } catch {
      // Missing or unsupported codec — try next candidate or fall back to procedural synth.
    }
  }
  return null;
}
