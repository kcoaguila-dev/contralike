// Hybrid 16-bit Neo-Arcade BGM Player:
//   1. Automatically probes optional MP3/OGG tracks under public/assets/audio/bgm/
//      (supporting per-stage overrides like stage_2.ogg / boss_5.mp3).
//   2. Falls back seamlessly with zero latency to the procedural 16-bit Web Audio
//      sequencer (with stage-specific tonal variations for Stages 1-6).
import type { SynthAudio } from './synth';
import { bgmCandidateUrls, loadFirstAvailableBuffer, type BgmTrack } from './manifest';

export type { BgmTrack };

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

// Stage-specific semitone transpose & BPM offset for procedural fallback variety across Stages 1-6.
const STAGE_FEEL: Record<number, { transpose: number; bpmDelta: number }> = {
  1: { transpose: 0, bpmDelta: 0 },
  2: { transpose: 2, bpmDelta: 4 },
  3: { transpose: -3, bpmDelta: -6 },
  4: { transpose: -5, bpmDelta: 2 },
  5: { transpose: 3, bpmDelta: 8 },
  6: { transpose: -2, bpmDelta: 10 },
};

function midiToHz(note: number): number {
  return 440 * Math.pow(2, (note - 69) / 12);
}

export class BgmPlayer {
  private track: BgmTrack = 'none';
  private stageId = 1;
  private stepIdx = 0;
  private nextTime = 0;
  private timer: number | null = null;
  private ducked = false;
  private trackGain: GainNode | null = null;

  // Optional external MP3/OGG track state
  private bufferCache = new Map<string, AudioBuffer | null>();
  private loadingKeys = new Set<string>();
  private activeSource: AudioBufferSourceNode | null = null;
  private usingExternal = false;

  constructor(private readonly audio: SynthAudio) {}

  isUsingExternalTrack(): boolean {
    return this.usingExternal;
  }

  setDucked(ducked: boolean): void {
    this.ducked = ducked;
    const ctx = this.audio.ensure();
    if (ctx && this.trackGain) {
      this.trackGain.gain.setTargetAtTime(ducked ? 0.25 : 1.0, ctx.currentTime, 0.08);
    }
  }

  setTrack(next: BgmTrack, stageId = this.stageId): void {
    const stageChanged = (next === 'stage' || next === 'boss') && stageId !== this.stageId;
    if (next === this.track && !stageChanged) return;
    this.track = next;
    this.stageId = stageId;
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

    this.stopExternalSource();
    // Brief fade-in on track switch.
    this.trackGain.gain.cancelScheduledValues(ctx.currentTime);
    this.trackGain.gain.setValueAtTime(0.01, ctx.currentTime);
    this.trackGain.gain.linearRampToValueAtTime(this.ducked ? 0.25 : 1.0, ctx.currentTime + 0.22);

    const cacheKey = next === 'stage' || next === 'boss' ? `${next}:${stageId}` : next;
    const cached = this.bufferCache.get(cacheKey);
    if (cached) {
      this.startExternalBuffer(ctx, cached);
      return;
    }

    // Start procedural synth immediately so there is zero silence gap.
    this.usingExternal = false;
    this.nextTime = ctx.currentTime + 0.04;
    if (this.timer === null && typeof window !== 'undefined') {
      this.timer = window.setInterval(() => this.schedule(), 40);
    }

    // Probe for optional external MP3/OGG once per track key; switch cleanly if present.
    if (!this.bufferCache.has(cacheKey) && !this.loadingKeys.has(cacheKey)) {
      this.loadingKeys.add(cacheKey);
      const baseUrl = typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL ? import.meta.env.BASE_URL : '/';
      const urls = bgmCandidateUrls(baseUrl, next, stageId);
      void loadFirstAvailableBuffer(ctx, urls).then((buf) => {
        this.loadingKeys.delete(cacheKey);
        this.bufferCache.set(cacheKey, buf);
        if (buf && this.track === next && (next !== 'stage' && next !== 'boss' || this.stageId === stageId)) {
          this.startExternalBuffer(ctx, buf);
        }
      });
    }
  }

  private startExternalBuffer(ctx: AudioContext, buf: AudioBuffer): void {
    if (!this.trackGain) return;
    this.stopSequencer();
    this.stopExternalSource();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(this.trackGain);
    src.start(ctx.currentTime);
    this.activeSource = src;
    this.usingExternal = true;
  }

  private stopExternalSource(): void {
    if (this.activeSource) {
      try { this.activeSource.stop(); } catch { /* already stopped */ }
      try { this.activeSource.disconnect(); } catch { /* ignore */ }
      this.activeSource = null;
    }
    this.usingExternal = false;
  }

  private stopSequencer(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  stop(): void {
    this.stopSequencer();
    this.stopExternalSource();
  }

  private schedule(): void {
    if (this.track === 'none' || this.usingExternal) return;
    const ctx = this.audio.ensure();
    if (!ctx || !this.trackGain || ctx.state !== 'running') return;
    const pat = PATTERNS[this.track];
    const feel = this.track === 'stage' ? (STAGE_FEEL[this.stageId] ?? STAGE_FEEL[1]!) : { transpose: 0, bpmDelta: 0 };
    const bpm = pat.bpm + feel.bpmDelta;
    const stepDur = 60 / bpm / 4; // 16th note
    while (this.nextTime < ctx.currentTime + 0.14) {
      const i = this.stepIdx % 16;
      const t = this.nextTime;
      const bass = pat.bass[i] ?? 0;
      const lead = pat.lead[i] ?? 0;
      if (bass > 0) this.tone(ctx, midiToHz(bass + feel.transpose), t, stepDur * 0.85, 'sawtooth', 0.24);
      if (lead > 0) this.tone(ctx, midiToHz(lead + feel.transpose), t, stepDur * 0.9, 'square', 0.14);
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
