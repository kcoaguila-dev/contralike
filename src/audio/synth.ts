// Procedural WebAudio SFX — consumes sim events only (one-way bus).
// No audio assets; every sound is synthesized so the greybox ships complete.
import type { SimEvent } from '../sim/events';

export class SynthAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;

  private ensure(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.22;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private blip(freq: number, dur: number, type: OscillatorType, vol = 1, slide = 0): void {
    const ctx = this.ensure(); if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t);
    if (slide !== 0) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(gain); gain.connect(this.master);
    osc.start(t); osc.stop(t + dur);
  }

  private noise(dur: number, vol = 0.7): void {
    const ctx = this.ensure(); if (!ctx || !this.master) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const gain = ctx.createGain(); gain.gain.value = vol;
    src.connect(gain); gain.connect(this.master);
    src.start();
  }

  handle(events: readonly SimEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'WEAPON_FIRE': this.blip(ev.weapon === 'laser' ? 880 : 220, 0.07, 'square', 0.5, -120); break;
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
