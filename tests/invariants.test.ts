import { describe, expect, it } from 'vitest';
import { createWorld, step, hashWorld } from '../src/sim/sim';
import { playerHurtbox } from '../src/sim/collision';
import { hurtboxSize, NEUTRAL_INPUT, type PlayerInput } from '../src/sim/types';
import { damagePlayer } from '../src/sim/player';
import { damageEnemy, FIRE_GATE_TICKS } from '../src/sim/enemies';
import { GROUND_Y } from '../src/data/stage1';
import { TUNING } from '../src/data/tuning';

const inp = (p: Partial<PlayerInput>): PlayerInput => ({ ...NEUTRAL_INPUT, ...p });
function settle(w: ReturnType<typeof createWorld>, n = 5): void {
  for (let i = 0; i < n; i++) step(w, [inp({})]);
}

describe('forgiving core hurtbox', () => {
  it('standing hurtbox is 12x22 inside a 32x48 sprite', () => {
    expect(hurtboxSize('idle')).toEqual({ w: 12, h: 22 });
    expect(hurtboxSize('run')).toEqual({ w: 12, h: 22 });
  });
  it('jumping/crouching hurtbox is 14x14', () => {
    expect(hurtboxSize('jump')).toEqual({ w: 14, h: 14 });
    expect(hurtboxSize('crouch')).toEqual({ w: 14, h: 14 });
  });
  it('hurtbox is centered and much smaller than the sprite', () => {
    const w = createWorld();
    const p = w.players[0]!;
    const hb = playerHurtbox(p);
    expect(hb.w * hb.h).toBeLessThan(p.spriteW * p.spriteH * 0.25);
  });
});

describe('modern mobility', () => {
  it('jump buffer: pressing jump slightly before landing still jumps', () => {
    const w = createWorld();
    const p = w.players[0]!;
    settle(w);
    expect(p.grounded).toBe(true);
    // Walk off nothing — simulate airborne fall then buffer before touchdown:
    p.pos.y = GROUND_Y - 48 - 26; p.vel.y = 300; p.grounded = false;
    step(w, [inp({ jumpPressed: true, jumpHeld: true })]); // buffered mid-air
    let jumped = false;
    for (let i = 0; i < 14; i++) { step(w, [inp({ jumpHeld: true })]); if (p.vel.y < -200) jumped = true; }
    expect(jumped).toBe(true);
  });
  it('coyote time: jump still works a few ticks after leaving a ledge', () => {
    const w = createWorld();
    const p = w.players[0]!;
    settle(w);
    // Force "just left ground" state with coyote window active.
    p.grounded = false; p.pos.y -= 2; p.vel.y = 10;
    step(w, [inp({})]); // coyote counts down from grounded settle? ensure set:
    p.coyoteTicks = 4; // 4 ticks < 85ms window (5 ticks)
    step(w, [inp({ jumpPressed: true, jumpHeld: true })]);
    expect(p.vel.y).toBeLessThan(-300);
  });
  it('variable jump: releasing jump cuts upward velocity', () => {
    const w = createWorld();
    const p = w.players[0]!;
    settle(w);
    step(w, [inp({ jumpPressed: true, jumpHeld: true })]);
    expect(p.vel.y).toBeLessThan(-500);
    const before = p.vel.y;
    step(w, [inp({ jumpHeld: false })]);
    expect(p.vel.y).toBeGreaterThan(before); // cut toward zero (plus gravity)
    expect(Math.abs(p.vel.y)).toBeLessThan(Math.abs(before) * 0.6);
  });
  it('dash grants i-frames for its 180ms window', () => {
    const w = createWorld();
    const p = w.players[0]!;
    settle(w);
    step(w, [inp({ dashPressed: true, moveX: 1 })]);
    expect(p.locomotion.kind).toBe('dash');
    expect(p.invulnTicks).toBeGreaterThan(0);
    const hp = p.hp;
    damagePlayer(w, p, 1);
    expect(p.hp).toBe(hp); // i-frames absorbed the hit
  });
  it('drop-through: down+jump on a one-way catwalk falls through', () => {
    const w = createWorld();
    const p = w.players[0]!;
    // Stand on the first catwalk (x 980..1240, top y=392).
    p.pos.x = 1050; p.pos.y = 392 - 48; p.vel.y = 0;
    step(w, [inp({})]);
    expect(p.grounded).toBe(true);
    const y0 = p.pos.y;
    step(w, [inp({ moveY: 1, jumpPressed: true, jumpHeld: true })]);
    for (let i = 0; i < 20; i++) step(w, [inp({})]);
    expect(p.pos.y).toBeGreaterThan(y0 + 30); // fell through toward the ground
  });
});

describe('300ms camera-bound firing rule', () => {
  it('gate is exactly 18 ticks (300ms at 60Hz)', () => {
    expect(FIRE_GATE_TICKS).toBe(18);
  });
  it('a rifleman inside the viewport cannot fire before 300ms', () => {
    const w = createWorld();
    w.enemies = w.enemies.filter((e) => e.kind === 'rifleman');
    const e = w.enemies[0]!;
    e.pos.x = 400; // inside initial camera (0..960)
    e.fireCooldownTicks = 0;
    for (let i = 0; i < FIRE_GATE_TICKS - 1; i++) step(w, [inp({})]);
    const enemyShots = w.projectiles.filter((pr) => pr.active && !pr.fromPlayer).length;
    expect(enemyShots).toBe(0);
  });
  it('off-screen enemies never fire', () => {
    const w = createWorld();
    const e = w.enemies.find((x) => x.kind === 'rifleman')!;
    e.fireCooldownTicks = 0; // ready, but far off-screen at spawn x=840? move far:
    e.pos.x = 3000;
    for (let i = 0; i < 120; i++) step(w, [inp({})]);
    expect(w.projectiles.some((pr) => pr.active && !pr.fromPlayer && pr.ownerId === e.id)).toBe(false);
  });
});

describe('weapons & deflect', () => {
  it('spread fires 5 pellets, laser pierces (def objects)', async () => {
    const { WEAPONS } = await import('../src/data/tuning');
    expect(WEAPONS.spread.pellets).toBe(5);
    expect(WEAPONS.laser.piercing).toBe(true);
    expect(WEAPONS.arc.aoeRadius).toBeGreaterThan(0);
  });
  it('deflect reflects an enemy bullet to player-owned along aim', () => {
    const w = createWorld();
    const p = w.players[0]!;
    settle(w);
    // Place an enemy bullet just in front of the player, flying at them.
    const shot = w.projectiles.find((pr) => !pr.active)!;
    shot.active = true; shot.fromPlayer = false; shot.ownerId = 99;
    shot.pos.x = p.pos.x + 44; shot.pos.y = p.pos.y + 24;
    shot.vel.x = -300; shot.vel.y = 0; shot.damage = 1; shot.lifeTicks = 99;
    step(w, [inp({ deflectPressed: true })]);
    expect(shot.fromPlayer).toBe(true);
    expect(shot.vel.x).toBeGreaterThan(0); // reflected along +x aim
    expect(w.events.some((ev) => ev.type === 'PARRY_DEFLECT')).toBe(true);
  });
  it('deflect cooldown is independent of gun cooldown', () => {
    const w = createWorld();
    const p = w.players[0]!;
    settle(w);
    step(w, [inp({ fireHeld: true })]);
    expect(p.fireCooldownTicks).toBeGreaterThan(0);
    step(w, [inp({ deflectPressed: true })]);
    expect(p.combat.kind).toBe('melee_deflect'); // worked despite gun on cooldown
  });
  it('death drops a weapon tier instead of stranding with nothing', () => {
    const w = createWorld({ playerCount: 1 });
    const p = w.players[0]!;
    p.weapons[0] = 'laser'; p.activeSlot = 0; p.hp = 1;
    damagePlayer(w, p, 1);
    expect(p.weapons[0]).toBe('spread'); // tier 2 -> tier 1, not blaster-zero in 1P death path
  });
});

describe('co-op from commit 1', () => {
  it('world models players as an array of 2', () => {
    const w = createWorld({ playerCount: 2 });
    expect(w.players).toHaveLength(2);
  });
  it('boss HP scales 1.5x in 2P', () => {
    const w1 = createWorld({ playerCount: 1 });
    const w2 = createWorld({ playerCount: 2 });
    const b1 = w1.enemies.find((e) => e.kind === 'boss')!;
    const b2 = w2.enemies.find((e) => e.kind === 'boss')!;
    expect(b2.maxHp).toBe(Math.round(b1.maxHp * 1.5));
  });
  it('downed player is revived by a partner standing close for 1.5s', () => {
    const w = createWorld({ playerCount: 2 });
    const [p1, p2] = w.players as [NonNullable<typeof w.players[0]>, NonNullable<typeof w.players[0]>];
    settle(w);
    p1.hp = 1; p1.invulnTicks = 0;
    damagePlayer(w, p1, 1);
    expect(p1.locomotion.kind).toBe('downed');
    p2.pos.x = p1.pos.x + 20; p2.pos.y = p1.pos.y;
    for (let i = 0; i < 100; i++) step(w, [inp({}), inp({})]);
    expect(p1.locomotion.kind).not.toBe('downed');
    expect(p1.alive).toBe(true);
    expect(p1.hp).toBe(1);
  });
  it('downed player bleeds out after 10s without a revive', () => {
    const w = createWorld({ playerCount: 2 });
    const [p1, p2] = w.players as [NonNullable<typeof w.players[0]>, NonNullable<typeof w.players[0]>];
    w.enemies = []; // isolate the bleed-out clock from combat (partner must survive to not end the run)
    settle(w);
    p2.pos.x = 2000; // partner far away
    p1.hp = 1; p1.invulnTicks = 0;
    damagePlayer(w, p1, 1);
    expect(p1.locomotion.kind).toBe('downed');
    for (let i = 0; i < 620; i++) step(w, [inp({}), inp({})]);
    expect(p1.alive).toBe(false);
  });
  it('trailing player snagged >2s behind camera gets drop-pod teleported', () => {
    const w = createWorld({ playerCount: 2 });
    const [p1, p2] = w.players as [NonNullable<typeof w.players[0]>, NonNullable<typeof w.players[0]>];
    p1.pos.x = 1500; p2.pos.x = 100; // camera will sit ~930+, p2 far behind
    for (let i = 0; i < 150; i++) step(w, [inp({}), inp({})]);
    expect(p2.pos.x).toBeGreaterThan(1000); // teleported forward near partner
  });
});

describe('boss phases & difficulty modes', () => {
  it('boss emits BOSS_PHASE_CHANGE at HP thresholds', () => {
    const w = createWorld();
    w.graceTicks = 0; // mid-fight state: spawn grace already over
    const boss = w.enemies.find((e) => e.kind === 'boss')!;
    boss.pos.x = 500; // in view so phase logic runs with a target
    damageEnemy(w, boss, Math.ceil(boss.maxHp * 0.4), true);
    let sawPhase2 = false;
    for (let i = 0; i < 30; i++) { step(w, [inp({})]); if (w.events.some((e) => e.type === 'BOSS_PHASE_CHANGE' && e.phase === 2)) sawPhase2 = true; }
    expect(sawPhase2).toBe(true);
    expect(boss.phase).toBe(2);
  });
  it('classic mode: one hit kills and ends a solo run', () => {
    const w = createWorld({ mode: 'classic' });
    const p = w.players[0]!;
    settle(w);
    damagePlayer(w, p, 1);
    expect(p.alive).toBe(false);
    for (let i = 0; i < 10; i++) step(w, [inp({})]);
    expect(w.gameOver).toBe(true);
  });
  it('standard mode: solo death respawns at checkpoint in <0.5s', () => {
    const w = createWorld({ mode: 'standard' });
    const p = w.players[0]!;
    settle(w);
    p.hp = 1; damagePlayer(w, p, 1);
    expect(p.alive).toBe(false);
    let ticks = 0;
    while (!p.alive && ticks < 40) { step(w, [inp({})]); ticks++; }
    expect(p.alive).toBe(true);
    expect(ticks).toBeLessThanOrEqual(30); // 0.5s at 60Hz
    expect(p.hp).toBe(3);
  });
});

describe('audit regressions (Phase 1 fix pass)', () => {
  it('1. piercing laser damages the same enemy exactly once per shot', async () => {
    const { spawnProjectile } = await import('../src/sim/projectiles');
    const w = createWorld();
    w.enemies = w.enemies.filter((e) => e.kind === 'rifleman');
    const e = w.enemies[0]!;
    e.pos.x = 400; e.pos.y = GROUND_Y - 44;
    const hp0 = e.hp;
    spawnProjectile(w.projectiles, {
      x: 360, y: e.pos.y + 22, vx: 980, vy: 0, damage: 2,
      fromPlayer: true, ownerId: 0, weapon: 'laser', piercing: true,
    });
    for (let i = 0; i < 16; i++) step(w, [inp({})]);
    expect(e.hp).toBe(hp0 - 2); // one hit of 2, not one per tick inside the AABB
  });

  it('2. runner contact damages a vulnerable player, never during dash i-frames', () => {
    const w = createWorld();
    const p = w.players[0]!;
    settle(w);
    w.enemies = w.enemies.filter((e) => e.kind === 'runner');
    const r = w.enemies[0]!;
    r.pos.x = p.pos.x; r.pos.y = p.pos.y + 6;
    const hp0 = p.hp;
    step(w, [inp({})]);
    expect(p.hp).toBe(hp0 - 1); // contact damage landed
    // Now dash through the same runner: i-frames must absorb contact.
    p.hp = hp0; p.invulnTicks = 0;
    step(w, [inp({ dashPressed: true, moveX: 1 })]);
    expect(p.locomotion.kind).toBe('dash');
    for (let i = 0; i < 4; i++) { r.pos.x = p.pos.x; r.pos.y = p.pos.y + 6; step(w, [inp({ moveX: 1 })]); }
    expect(p.hp).toBe(hp0);
  });

  it('3. arc grenade exploding on the floor splashes a nearby enemy', async () => {
    const { spawnProjectile } = await import('../src/sim/projectiles');
    const w = createWorld();
    w.enemies = w.enemies.filter((e) => e.kind === 'turret');
    const t = w.enemies[0]!;
    t.pos.x = 600; t.pos.y = GROUND_Y - 30;
    const hp0 = t.hp;
    // Grenade falls at x=580 — never inside the turret AABB (600..634);
    // only the floor explosion can hurt it.
    spawnProjectile(w.projectiles, {
      x: 580, y: 430, vx: 0, vy: 320, damage: 3,
      fromPlayer: true, ownerId: 0, weapon: 'arc', aoeRadius: 54,
    });
    for (let i = 0; i < 14; i++) step(w, [inp({})]);
    expect(t.hp).toBeLessThan(hp0);
  });

  it('4. deflect pressed 3 ticks before the bullet arrives still parries it', () => {
    const w = createWorld();
    const p = w.players[0]!;
    settle(w);
    const shot = w.projectiles.find((pr) => !pr.active)!;
    shot.active = true; shot.fromPlayer = false; shot.ownerId = 99;
    // 69px ahead of the player's centre: at 300px/s it enters deflect range
    // (54px) after ~3 ticks — inside the 6-tick melee_deflect window.
    shot.pos.x = p.pos.x + 16 + 69; shot.pos.y = p.pos.y + 24;
    shot.vel.x = -300; shot.vel.y = 0; shot.damage = 1; shot.lifeTicks = 99;
    step(w, [inp({ deflectPressed: true })]);
    for (let i = 0; i < 7; i++) step(w, [inp({})]);
    expect(shot.fromPlayer).toBe(true); // parried mid-window, not just on the press tick
    expect(w.events.some((ev) => ev.type === 'PARRY_DEFLECT') || shot.deflected).toBe(true);
  });

  it('5. fast-falling body below a one-way platform does not snap up onto it', async () => {
    const { resolveVertical } = await import('../src/sim/collision');
    const plat = [{ rect: { x: 0, y: 400, w: 200, h: 14 }, oneWay: true }];
    // Feet already 40px below the platform top, falling at 900 px/s.
    // Buggy tolerance (velY+2 = 902px) snaps it up; correct per-tick
    // tolerance is 900/60+2 = 17px, so no snap may occur.
    const res = resolveVertical({ x: 50, y: 400 + 40 - 48, w: 20, h: 48 }, 400, 900, plat, false);
    expect(res.grounded).toBe(false);
    expect(res.y).toBe(400 + 40 - 48);
    // Sanity: a genuine landing (feet 10px past the top) still grounds.
    const land = resolveVertical({ x: 50, y: 400 + 10 - 48, w: 20, h: 48 }, 395, 900, plat, false);
    expect(land.grounded).toBe(true);
    expect(land.y).toBe(400 - 48);
  });
});

describe('determinism & architecture', () => {
  it('same seed + same inputs -> identical hash after 600 ticks', () => {
    const run = (): string => {
      const w = createWorld({ seed: 42 });
      for (let i = 0; i < 600; i++) {
        step(w, [inp({ moveX: i % 90 < 40 ? 1 : 0, fireHeld: i % 3 === 0, jumpPressed: i === 120, jumpHeld: i >= 120 && i < 135 })]);
      }
      return hashWorld(w);
    };
    expect(run()).toBe(run());
  });
  it('checkpoints arm before miniboss and boss', () => {
    const w = createWorld();
    const p = w.players[0]!;
    p.pos.x = 2450;
    step(w, [inp({})]);
    expect(w.checkpointIndex).toBe(0);
    p.pos.x = 3300;
    step(w, [inp({})]);
    expect(w.checkpointIndex).toBe(1);
  });
  it('stage has the 4-beat cast: intro enemies, miniboss, boss', () => {
    const w = createWorld();
    const kinds = w.enemies.map((e) => e.kind);
    expect(kinds).toContain('miniboss');
    expect(kinds).toContain('boss');
    expect(kinds).toContain('sniper');
    expect(kinds).toContain('turret');
  });
});

describe('1-4 player co-op', () => {
  it('createWorld 4P spawns 4 staggered players and scales Leviathan HP 2.3x', () => {
    const w = createWorld({ playerCount: 4 });
    expect(w.players).toHaveLength(4);
    expect(w.players.map((p) => p.pos.x)).toEqual([80, 116, 152, 188]);
    const boss = w.enemies.find((e) => e.kind === 'boss')!;
    expect(boss.hp).toBe(Math.round(TUNING.bossHp1P * 2.3));
    expect(boss.maxHp).toBe(boss.hp);
  });
  it('4P: three downed with P4 standing is not game over, and P4 can revive a teammate', () => {
    const w = createWorld({ playerCount: 4 });
    settle(w);
    w.enemies.length = 0; // isolate co-op logic from stage combat
    for (const p of w.players.slice(0, 3)) { p.hp = 1; damagePlayer(w, p, 5); }
    expect(w.players.slice(0, 3).every((p) => p.locomotion.kind === 'downed')).toBe(true);
    expect(w.gameOver).toBe(false);
    const p4 = w.players[3]!;
    const p1 = w.players[0]!;
    p4.pos.x = p1.pos.x; p4.pos.y = p1.pos.y; p4.prevPos.x = p1.pos.x; p4.prevPos.y = p1.pos.y;
    for (let i = 0; i < 150; i++) step(w, [inp({}), inp({}), inp({}), inp({})]);
    expect(p1.locomotion.kind).not.toBe('downed');
    expect(p1.alive).toBe(true);
    expect(w.gameOver).toBe(false);
  });
  it('4P: lagging P4 behind the camera gets DROP_POD catch-up onto a teammate', () => {
    const w = createWorld({ playerCount: 4 });
    w.enemies.length = 0;
    w.camera.x = 1000;
    for (const p of w.players.slice(0, 3)) { p.pos.x = 1200; p.prevPos.x = 1200; }
    const p4 = w.players[3]!;
    let pod = false;
    for (let i = 0; i < 150; i++) {
      step(w, [inp({}), inp({}), inp({}), inp({})]);
      if (w.events.some((e) => e.type === 'DROP_POD' && e.playerId === 3)) pod = true;
    }
    expect(pod).toBe(true);
    expect(p4.pos.x).toBeGreaterThan(1000);
    expect(p4.invulnTicks).toBeGreaterThan(0);
  });
});

describe('spawn grace', () => {
  it('enemies hold position for the first 3 s, then engage', () => {
    const w = createWorld();
    const runner = w.enemies.find((e) => e.kind === 'runner')!;
    const x0 = runner.pos.x;
    for (let i = 0; i < 60; i++) step(w, [inp({})]);
    expect(w.graceTicks).toBeGreaterThan(0);
    expect(runner.pos.x).toBe(x0); // frozen during grace
    expect(w.players[0]!.hp).toBe(TUNING.playerMaxHpStandard); // untouched at spawn
    for (let i = 0; i < 240; i++) step(w, [inp({})]);
    expect(w.graceTicks).toBe(0);
    expect(runner.pos.x).toBeLessThan(x0); // now charging the player
  });
});
