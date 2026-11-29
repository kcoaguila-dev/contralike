// Externalized tuning — every feel constant lives here (spec rule 6).
// Game-feel changes are data edits, never physics rewrites.
export const TUNING = {
  gravity: 2100,
  moveSpeed: 265,
  airControl: 0.82,
  jumpVelocity: 790,
  jumpCutMultiplier: 0.42, // release jump -> upward velocity scaled by this
  coyoteMs: 85,
  jumpBufferMs: 100,
  dashSpeed: 640,
  dashMs: 180, // dash duration == i-frame window
  dashCooldownMs: 420,
  dashMomentumDecay: 0.86, // per-tick velocity retention after dash ends
  playerMaxHpStandard: 3,
  respawnMs: 400, // < 0.5 s (spec)
  spawnGraceMs: 3000, // enemies hold position at stage start — no deaths at spawn
  reviveWindowMs: 10_000,
  reviveChannelMs: 1_500,
  reviveRadius: 52,
  catchUpLagMs: 2_000, // trailing player snagged > 2 s -> drop-pod teleport
  cameraLead: 90,
  viewportW: 960,
  viewportH: 540,
  enemyFireGateMs: 300, // enemies may not fire until 300 ms inside viewport
  sniperTelegraphMs: 350,
  deflectCooldownMs: 380, // independent of gun fire rate (spec)
  deflectRange: 46,
  deflectArcDot: 0.15, // deflect cone around aim/facing
  bossHp1P: 220,
  bossHpCoopScale: 1.5,
  bossHpScaleByPlayers: [1.0, 1.5, 1.9, 2.3] as readonly [number, number, number, number],
  minibossHp: 70,
} as const;

export type WeaponId = 'blaster' | 'spread' | 'laser' | 'arc' | 'flame';

export interface WeaponDef {
  readonly id: WeaponId;
  readonly damage: number;
  readonly cooldownMs: number;
  readonly projectileSpeed: number;
  readonly pellets: number;
  readonly spreadRad: number;
  readonly piercing: boolean;
  readonly gravityScale: number; // 1 for arc grenades, 0 for bullets
  readonly aoeRadius: number;
  readonly tier: number; // death drops one tier (spec: two-slot inventory)
  readonly color: number;
  readonly lifeTicks?: number; // projectile lifespan cap (flame range limit)
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  blaster: { id: 'blaster', damage: 1, cooldownMs: 130, projectileSpeed: 760, pellets: 1, spreadRad: 0, piercing: false, gravityScale: 0, aoeRadius: 0, tier: 0, color: 0xffe066 },
  spread: { id: 'spread', damage: 1, cooldownMs: 240, projectileSpeed: 720, pellets: 5, spreadRad: 0.16, piercing: false, gravityScale: 0, aoeRadius: 0, tier: 1, color: 0xff8a5c },
  laser: { id: 'laser', damage: 2, cooldownMs: 300, projectileSpeed: 980, pellets: 1, spreadRad: 0, piercing: true, gravityScale: 0, aoeRadius: 0, tier: 2, color: 0x67e8f9 },
  arc: { id: 'arc', damage: 3, cooldownMs: 460, projectileSpeed: 560, pellets: 1, spreadRad: 0, piercing: false, gravityScale: 1, aoeRadius: 54, tier: 2, color: 0xb6ff6e },
  flame: { id: 'flame', damage: 1, cooldownMs: 55, projectileSpeed: 430, pellets: 1, spreadRad: 0.05, piercing: true, gravityScale: 0, aoeRadius: 0, tier: 3, color: 0xff8c42, lifeTicks: 17 },
};

export const WEAPON_DROP_ORDER: readonly WeaponId[] = ['blaster', 'spread', 'laser', 'arc'];
