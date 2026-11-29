// Local persistence for Stage Clear medals, best times, and 1CC/No-Death badges.
export interface StageRecord {
  cleared: boolean;
  noDeath: boolean;
  bestScore: number;
  bestTimeMs: number;
}

export type MedalStore = Record<number, StageRecord>;

const MEDAL_KEY = 'contralike-medals-v1';

export function loadMedals(): MedalStore {
  try {
    const raw = localStorage.getItem(MEDAL_KEY);
    if (raw) return JSON.parse(raw) as MedalStore;
  } catch { /* ignore */ }
  return {};
}

export function recordStageClear(stageId: number, score: number, timeMs: number, deaths: number): MedalStore {
  const store = loadMedals();
  const prev = store[stageId];
  store[stageId] = {
    cleared: true,
    noDeath: (prev?.noDeath ?? false) || deaths === 0,
    bestScore: Math.max(prev?.bestScore ?? 0, score),
    bestTimeMs: prev ? Math.min(prev.bestTimeMs, timeMs) : timeMs,
  };
  try { localStorage.setItem(MEDAL_KEY, JSON.stringify(store)); } catch { /* ignore */ }
  return store;
}

export function formatTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  const tenths = Math.floor((ms % 1000) / 100);
  return `${m}:${String(s).padStart(2, '0')}.${tenths}`;
}
