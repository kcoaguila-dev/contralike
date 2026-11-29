// Hybrid Audio Engine: optional external MP3/OGG/WAV layered foley SFX +
// upgraded multi-layer procedural 16-bit Web Audio synth fallback + Master/SFX/BGM Mixer.
// Consumes sim events only; never mutates simulation state.
import type { SimEvent } from '../sim/events';
import {
  ALL_SFX_IDS,
  loadFirstAvailableBuffer,
  sfxCandidateUrls,
  type SfxId,
} from './manifest';

export interface AudioSettings {
  masterVol: number; // 0..1
  sfxVol: number;    // 0..1
  bgmVol: number;    // 0..1
  muted: boolean;
}

const AUDIO_STORAGE_KEY = 'contralike-audio-v1';

export const DEFAULT_AUDIO_SETTINGS: AudioSettings = {
  masterVol: 0.7,
  sfxVol: 0.85,
  bgmVol: 0.55,
  muted: false,
};

export function loadAudioSettings(): AudioSettings {
  try {
    const raw = localStorage.getItem(AUDIO_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AudioSettings>;
      return { ...DEFAULT_AUDIO_SETTINGS, ...parsed };
    }
  } catch { /* ignore private mode / headless */ }
  return { ...DEFAULT_AUDIO_SETTINGS };
}

export function saveAudioSettings(s: AudioSettings): void {
  try { localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

export class SynthAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private bgmBus: GainNode | null = null;
  private settings: AudioSettings = loadAudioSettings();
  private sfxBuffers = new Map<SfxId, AudioBuffer | null>();
  private sfxProbeStarted = false;

  private applyGains(): void {
    if (!this.master || !this.sfxBus || !this.bgmBus) return;
    const m = this.settings.muted ? 0 : this.settings.masterVol * 0.35;
    this.master.gain.value = m;
    this.sfxBus.gain.value = this.settings.sfxVol;
    this.bgmBus.gain.value = this.settings.bgmVol;
  }

  ensure(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.sfxBus = this.ctx.createGain();
      this.bgmBus = this.ctx.createGain();
      this.sfxBus.connect(this.master);
      this.bgmBus.connect(this.master);
      this.master.connect(this.ctx.destination);
      this.applyGains();
      this.preloadExternalSfx();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  /** Lazily probes public/assets/audio/sfx/ for optional MP3/OGG/WAV foley clips. */
  preloadExternalSfx(): void {
    if (this.sfxProbeStarted || !this.ctx) return;
    this.sfxProbeStarted = true;
    const ctx = this.ctx;
    const baseUrl = typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL ? import.meta.env.BASE_URL : '/';
    for (const id of ALL_SFX_IDS) {
      void loadFirstAvailableBuffer(ctx, sfxCandidateUrls(baseUrl, id)).then((buf) => {
        this.sfxBuffers.set(id, buf);
      });
    }
  }

  getLoadedExternalSfxCount(): number {
    let count = 0;
    for (const buf of this.sfxBuffers.values()) {
      if (buf !== null) count++;
    }
    return count;
  }

  getBgmDestination(): GainNode | null {
    this.ensure();
    return this.bgmBus;
  }

  getSettings(): AudioSettings {
    return { ...this.settings };
  }

  setSettings(next: Partial<AudioSettings>): AudioSettings {
    this.settings = { ...this.settings, ...next };
    saveAudioSettings(this.settings);
    this.applyGains();
    return this.getSettings();
  }

  private playBuffer(id: SfxId, vol = 1, pitchJitter = 0.04): boolean {
    const buf = this.sfxBuffers.get(id);
    if (!buf || !this.ctx || !this.sfxBus) return false;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    if (pitchJitter > 0) {
      src.playbackRate.value = 1 + (Math.random() * 2 - 1) * pitchJitter;
    }
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(g);
    g.connect(this.sfxBus);
    src.start();
    return true;
  }

  private blip(freq: number, dur: number, type: OscillatorType, vol = 1, slide = 0, delay = 0): void {
    const ctx = this.ensure(); if (!ctx || !this.sfxBus) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t);
    if (slide !== 0) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain); gain.connect(this.sfxBus);
    osc.start(t); osc.stop(t + dur);
  }

  private filteredNoise(dur: number, vol = 0.7, filterType: BiquadFilterType = 'bandpass', freq = 1400, delay = 0): void {
    const ctx = this.ensure(); if (!ctx || !this.sfxBus) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 1.35);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const filt = ctx.createBiquadFilter();
    filt.type = filterType;
    filt.frequency.value = freq;
    const gain = ctx.createGain(); gain.gain.value = vol;
    src.connect(filt); filt.connect(gain); gain.connect(this.sfxBus);
    src.start(ctx.currentTime + delay);
  }

  private playLayeredSfx(id: SfxId, synthFallback: () => void, externalVol = 0.95): void {
    // If a studio foley clip is loaded, play it; otherwise run layered procedural synth.
    if (this.playBuffer(id, externalVol)) return;
    synthFallback();
  }

  handle(events: readonly SimEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'WEAPON_FIRE': {
          const id: SfxId =
            ev.weapon === 'laser' ? 'laser'
              : ev.weapon === 'arc' ? 'arc'
                : ev.weapon === 'spread' ? 'spread'
                  : ev.weapon === 'enemy' ? 'enemy_fire'
                    : 'blaster';
          this.playLayeredSfx(id, () => {
            if (id === 'laser') {
              this.blip(980, 0.09, 'sawtooth', 0.42, -520);
              this.blip(1420, 0.06, 'sine', 0.28, -420);
            } else if (id === 'arc') {
              this.blip(175, 0.11, 'triangle', 0.65, -95);
              this.filteredNoise(0.08, 0.42, 'lowpass', 700);
            } else if (id === 'spread') {
              this.filteredNoise(0.09, 0.62, 'bandpass', 1100);
              this.blip(190, 0.07, 'square', 0.45, -110);
            } else if (id === 'enemy_fire') {
              this.blip(310, 0.05, 'square', 0.22, -140);
            } else {
              this.blip(260, 0.065, 'square', 0.45, -135);
              this.filteredNoise(0.04, 0.3, 'highpass', 2400);
            }
          });
          break;
        }
        case 'HIT_CONFIRMED': {
          this.playLayeredSfx('hit', () => {
            this.filteredNoise(0.045, 0.48, 'bandpass', 1800);
          }, 0.85);
          if (ev.killed) {
            this.playLayeredSfx('kill', () => {
              this.blip(150, 0.17, 'sawtooth', 0.68, -95);
              this.filteredNoise(0.18, 0.6, 'lowpass', 950);
            });
          }
          break;
        }
        case 'ENEMY_DOWN': {
          if (ev.kind === 'boss' || ev.kind === 'miniboss') {
            this.playLayeredSfx('boss_kill', () => {
              this.filteredNoise(0.45, 0.85, 'lowpass', 650);
              this.blip(110, 0.4, 'sawtooth', 0.85, -70);
              this.filteredNoise(0.32, 0.65, 'bandpass', 1200, 0.14);
            });
          }
          break;
        }
        case 'PARRY_DEFLECT': {
          this.playLayeredSfx('parry', () => {
            this.blip(1320, 0.12, 'triangle', 0.85, 520);
            this.blip(1980, 0.09, 'sine', 0.45, 340, 0.02);
          });
          break;
        }
        case 'PLAYER_HIT': {
          this.playLayeredSfx('player_hit', () => {
            this.blip(115, 0.2, 'sawtooth', 0.85, -65);
            this.filteredNoise(0.12, 0.45, 'lowpass', 800);
          });
          break;
        }
        case 'PLAYER_DOWNED': {
          this.playLayeredSfx('player_downed', () => {
            this.blip(95, 0.4, 'sawtooth', 0.95, -45);
            this.blip(68, 0.35, 'triangle', 0.7, -28, 0.08);
          });
          break;
        }
        case 'PLAYER_REVIVED': {
          this.playLayeredSfx('player_revived', () => {
            this.blip(520, 0.16, 'triangle', 0.75, 280);
            this.blip(780, 0.14, 'sine', 0.55, 220, 0.08);
          });
          break;
        }
        case 'WEAPON_PICKUP': {
          this.playLayeredSfx('pickup', () => {
            this.blip(660, 0.1, 'triangle', 0.65, 180);
            this.blip(880, 0.12, 'square', 0.42, 220, 0.06);
          });
          break;
        }
        case 'BOSS_PHASE_CHANGE': {
          this.playLayeredSfx('boss_phase', () => {
            this.filteredNoise(0.32, 0.8, 'lowpass', 600);
            this.blip(72, 0.36, 'sawtooth', 0.9, 32);
          });
          break;
        }
        case 'CHECKPOINT': {
          this.playLayeredSfx('checkpoint', () => {
            this.blip(440, 0.09, 'triangle', 0.5, 110);
            this.blip(660, 0.11, 'triangle', 0.5, 140, 0.07);
          });
          break;
        }
        case 'STAGE_COMPLETE': {
          this.playLayeredSfx('stage_complete', () => {
            this.blip(523, 0.14, 'triangle', 0.75, 0);
            this.blip(659, 0.14, 'triangle', 0.75, 0, 0.12);
            this.blip(784, 0.28, 'triangle', 0.85, 120, 0.24);
          });
          break;
        }
        default: break;
      }
    }
  }
}
