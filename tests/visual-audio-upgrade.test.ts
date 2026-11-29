import { describe, expect, it } from 'vitest';
import { bgmCandidateUrls, sfxCandidateUrls, ALL_SFX_IDS } from '../src/audio/manifest';
import { SynthAudio } from '../src/audio/synth';
import { BgmPlayer } from '../src/audio/bgm';

describe('Visual & Audio Craft Upgrade', () => {
  it('resolves per-stage MP3/OGG BGM overrides before generic track fallbacks', () => {
    expect(bgmCandidateUrls('/contralike/', 'stage', 3)).toEqual([
      '/contralike/assets/audio/bgm/stage_3.ogg',
      '/contralike/assets/audio/bgm/stage_3.mp3',
      '/contralike/assets/audio/bgm/stage.ogg',
      '/contralike/assets/audio/bgm/stage.mp3',
    ]);
    expect(bgmCandidateUrls('/contralike', 'boss', 6)).toEqual([
      '/contralike/assets/audio/bgm/boss_6.ogg',
      '/contralike/assets/audio/bgm/boss_6.mp3',
      '/contralike/assets/audio/bgm/boss.ogg',
      '/contralike/assets/audio/bgm/boss.mp3',
    ]);
    expect(bgmCandidateUrls('/', 'title')).toEqual([
      '/assets/audio/bgm/title.ogg',
      '/assets/audio/bgm/title.mp3',
    ]);
  });

  it('resolves layered foley SFX candidates (.ogg, .mp3, .wav) for every SFX ID', () => {
    expect(ALL_SFX_IDS.length).toBeGreaterThanOrEqual(15);
    for (const id of ALL_SFX_IDS) {
      expect(sfxCandidateUrls('/', id)).toEqual([
        `/assets/audio/sfx/${id}.ogg`,
        `/assets/audio/sfx/${id}.mp3`,
        `/assets/audio/sfx/${id}.wav`,
      ]);
    }
  });

  it('operates safely headless without AudioContext or window across all stage tracks & events', () => {
    const audio = new SynthAudio();
    const bgm = new BgmPlayer(audio);
    for (let stageId = 1; stageId <= 6; stageId++) {
      expect(() => bgm.setTrack('stage', stageId)).not.toThrow();
      expect(() => bgm.setTrack('boss', stageId)).not.toThrow();
    }
    expect(() => bgm.setTrack('victory')).not.toThrow();
    expect(() => bgm.setDucked(true)).not.toThrow();
    expect(() => audio.handle([
      { type: 'WEAPON_FIRE', playerId: 0, weapon: 'blaster', x: 100, y: 100 },
      { type: 'WEAPON_FIRE', playerId: 0, weapon: 'spread', x: 100, y: 100 },
      { type: 'WEAPON_FIRE', playerId: 0, weapon: 'laser', x: 100, y: 100 },
      { type: 'WEAPON_FIRE', playerId: 0, weapon: 'arc', x: 100, y: 100 },
      { type: 'HIT_CONFIRMED', enemyId: 1, x: 200, y: 100, damage: 2, killed: true },
      { type: 'ENEMY_DOWN', enemyId: 1, kind: 'boss', x: 400, y: 300 },
      { type: 'PARRY_DEFLECT', playerId: 0, x: 120, y: 120 },
      { type: 'BOSS_PHASE_CHANGE', phase: 2, hp: 100, maxHp: 200 },
      { type: 'STAGE_COMPLETE' },
    ])).not.toThrow();
    expect(bgm.isUsingExternalTrack()).toBe(false);
    expect(audio.getLoadedExternalSfxCount()).toBe(0);
    bgm.stop();
  });

  it('updates and returns mixer settings cleanly', () => {
    const audio = new SynthAudio();
    const updated = audio.setSettings({ masterVol: 0.5, bgmVol: 0.4, sfxVol: 0.9, muted: true });
    expect(updated).toEqual({ masterVol: 0.5, bgmVol: 0.4, sfxVol: 0.9, muted: true });
  });
});
