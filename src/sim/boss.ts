// Boss + miniboss phase logic (Neon-owned contract file).
// Phases are HP-threshold driven; every transition emits BOSS_PHASE_CHANGE
// exactly once. Boss HP scales 1.5x in 2P (applied at spawn in sim.ts).
import type { EnemyState } from './types';

export function bossPhaseForHp(e: EnemyState): number {
  const ratio = e.hp / e.maxHp;
  if (e.kind === 'miniboss') return ratio <= 0.5 ? 2 : 1;
  if (ratio <= 0.33) return 3;
  if (ratio <= 0.66) return 2;
  return 1;
}

/** Fire cadence (ticks between volleys) per boss kind + phase. */
export function bossVolleyTicks(e: EnemyState): number {
  if (e.kind === 'miniboss') return e.phase === 2 ? 52 : 78;
  return e.phase === 3 ? 44 : e.phase === 2 ? 62 : 84;
}

/** Projectiles per volley per phase — patterns remix, HP never inflates fodder. */
export function bossVolleyCount(e: EnemyState): number {
  if (e.kind === 'miniboss') return e.phase === 2 ? 5 : 3;
  return e.phase === 3 ? 7 : e.phase === 2 ? 5 : 3;
}

export function isBossKind(kind: EnemyState['kind']): boolean {
  return kind === 'boss' || kind === 'miniboss';
}
