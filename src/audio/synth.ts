// Procedural WebAudio SFX + Master/SFX/BGM Mixer — consumes sim events only.
import type { SimEvent } from '../sim/events';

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
  } catch { /* ignore private mode */ }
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
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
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

  private blip(freq: number, dur: number, type: OscillatorType, vol = 1, slide = 0): void {
    const ctx = this.ensure(); if (!ctx || !this.sfxBus) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t);
    if (slide !== 0) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain); gain.connect(this.sfxBus);
    osc.start(t); osc.stop(t + dur);
  }

  private noise(dur: number, vol = 0.7): void {
    const ctx = this.ensure(); if (!ctx || !this.sfxBus) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const gain = ctx.createGain(); gain.gain.value = vol;
    src.connect(gain); gain.connect(this.sfxBus);
    src.start();
  }

  handle(events: readonly SimEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'WEAPON_FIRE': this.blip(ev.weapon === 'laser' ? 880 : ev.weapon === 'arc' ? 160 : 220, 0.07, 'square', 0.5, -120); break;
        case 'HIT_CONFIRMED': this.noise(0.05, 0.5); if (ev.killed) this.blip(140, 0.16, 'sawtooth', 0.7, -80); break;
        case 'PARRY_DEFLECT': this.blip(1320, 0.12, 'triangle', 0.9, 500); break;
        case 'PLAYER_HIT': this.blip(110, 0.2, 'sawtooth', 0.9, -60); break;
        case 'PLAYER_DOWNED': this.blip(90, 0.4, 'sawtooth', 1, -40); break;
        case 'PLAYER_REVIVED': this.blip(520, 0.18, 'triangle', 0.8, 320); break;
        case 'WEAPON_PICKUP': this.blip(660, 0.12, 'triangle', 0.7, 220); break;
        case 'BOSS_PHASE_CHANGE': this.noise(0.3, 0.8); this.blip(70, 0.35, 'sawtooth', 0.9, 30); break;
        case 'CHECKPOINT': this.blip(440, 0.1, 'triangle', 0.5, 110); break;
        case 'STAGE_COMPLETE': this.blip(523, 0.3, 'triangle', 0.8, 260); break;
        default: break;
      }
    }
  }
}
