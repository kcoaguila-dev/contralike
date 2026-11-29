// Procedural 16-bit Neo-Arcade BGM Sequencer (Web Audio API, zero external files).
// Runs a 16th-note lookahead scheduler with 4 distinct tracks:
//   title   — moody cyberpunk synth pulse (112 BPM)
//   stage   — driving Contra-style dockyard synth-rock (142 BPM)
//   boss    — tense minor-key boss anthem (156 BPM)
//   victory — heroic arcade fanfare loop (132 BPM)
import type { SynthAudio } from './synth';

export type BgmTrack = 'none' | 'title' | 'stage' | 'boss' | 'victory';

interface Pattern {
  readonly bpm: number;
  readonly bass: readonly number[]; // MIDI note numbers (0 = rest)
  readonly lead: readonly number[];
  readonly kick: readonly number[]; // 1 = hit
  readonly hat: readonly number[];
}

const PATTERNS: Record<Exclude<BgmTrack, 'none'>, Pattern> = {
  title: {
    bpm: 112,
    bass: [40, 0, 40, 0, 40, 0, 43, 0, 45, 0, 45, 0, 43, 0, 38, 0],
    lead: [64, 0, 0, 67, 71, 0, 0, 67, 69, 0, 0, 67, 64, 0, 62, 0],
    kick: [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0],
    hat:  [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
  },
  stage: {
    bpm: 142,
    bass: [40, 40, 52, 40, 43, 43, 55, 43, 45, 45, 57, 45, 47, 47, 50, 47],
    lead: [64, 0, 67, 71, 72, 0, 71, 67, 69, 0, 67, 64, 62, 64, 67, 0],
    kick: [1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 1, 0, 0, 1],
    hat:  [0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1],
  },
  boss: {
    bpm: 156,
    bass: [38, 38, 38, 41, 38, 38, 44, 43, 38, 38, 38, 41, 45, 44, 43, 41],
    lead: [62, 65, 68, 69, 68, 65, 62, 0, 74, 73, 72, 69, 68, 65, 64, 62],
    kick: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 0, 1],
    hat:  [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
  },
  victory: {
    bpm: 132,
    bass: [48, 0, 48, 55, 53, 0, 55, 0, 57, 0, 55, 0, 52, 0, 48, 0],
    lead: [72, 0, 76, 79, 84, 0, 79, 0, 81, 0, 79, 76, 72, 0, 0, 0],
    kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0],
    hat:  [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
  },
};

function midiToHz(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12);
}

export class BgmPlayer {
  private track: BgmTrack = 'none';
  private stepIdx = 0;
  private nextTime = 0;
  private timer: number | null = null;
  private ducked = false;
  private trackGain: GainNode | null = null;

  constructor(private readonly audio: SynthAudio) {}

  setDucked(ducked: boolean): void {
    this.ducked = ducked;
    const ctx = this.audio.ensure();
    if (ctx && this.trackGain) {
      this.trackGain.gain.setTargetAtTime(ducked ? 0.25 : 1.0, ctx.currentTime, 0.08);
    }
  }

  setTrack(next: BgmTrack): void {
    if (next === this.track) return;
    this.track = next;
    this.stepIdx = 0;
    if (next === 'none') {
      this.stop();
      return;
    }
    const ctx = this.audio.ensure();
    const dest = this.audio.getBgmDestination();
    if (!ctx || !dest) return;
    if (!this.trackGain) {
      this.trackGain = ctx.createGain();
      this.trackGain.connect(dest);
    }
    // Brief fade-in on track switch.
    this.trackGain.gain.cancelScheduledValues(ctx.currentTime);
    this.trackGain.gain.setValueAtTime(0.01, ctx.currentTime);
    this.trackGain.gain.linearRampToValueAtTime(this.ducked ? 0.25 : 1.0, ctx.currentTime + 0.22);
    this.nextTime = ctx.currentTime + 0.04;
    if (this.timer === null) {
      this.timer = window.setInterval(() => this.schedule(), 40);
    }
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private schedule(): void {
    if (this.track === 'none') return;
    const ctx = this.audio.ensure();
    if (!ctx || !this.trackGain || ctx.state !== 'running') return;
    const pat = PATTERNS[this.track];
    const stepDur = 60 / pat.bpm / 4; // 16th note
    while (this.nextTime < ctx.currentTime + 0.14) {
      const i = this.stepIdx % 16;
      const t = this.nextTime;
      const bass = pat.bass[i] ?? 0;
      const lead = pat.lead[i] ?? 0;
      if (bass > 0) this.tone(ctx, midiToHz(bass), t, stepDur * 0.85, 'sawtooth', 0.24);
      if (lead > 0) this.tone(ctx, midiToHz(lead), t, stepDur * 0.9, 'square', 0.14);
      if (pat.kick[i]) this.kick(ctx, t);
      if (pat.hat[i]) this.hat(ctx, t);
      this.nextTime += stepDur;
      this.stepIdx++;
    }
  }

  private tone(ctx: AudioContext, freq: number, t: number, dur: number, type: OscillatorType, vol: number): void {
    if (!this.trackGain) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g); g.connect(this.trackGain);
    osc.start(t); osc.stop(t + dur);
  }

  private kick(ctx: AudioContext, t: number): void {
    if (!this.trackGain) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.09);
    g.gain.setValueAtTime(0.42, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    osc.connect(g); g.connect(this.trackGain);
    osc.start(t); osc.stop(t + 0.11);
  }

  private hat(ctx: AudioContext, t: number): void {
    if (!this.trackGain) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * 0.025));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 6500;
    const g = ctx.createGain(); g.gain.value = 0.09;
    src.connect(hp); hp.connect(g); g.connect(this.trackGain);
    src.start(t);
  }
}
