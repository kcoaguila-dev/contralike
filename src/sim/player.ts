// Player simulation: concurrent locomotion + combat FSMs, modern mobility
// (jump buffer, coyote, jump cut, i-frame dash), 8-way aim, two-slot weapons,
// and the signature melee bullet-deflect on its own cooldown.
import { TUNING, WEAPONS } from '../data/tuning';
import { msToTicks } from './constants';
import { playerBody, resolveHorizontal, resolveVertical } from './collision';
import { spawnProjectile } from './projectiles';
import type { PlayerInput, PlayerState, WorldState } from './types';

const COYOTE = msToTicks(TUNING.coyoteMs);
const BUFFER = msToTicks(TUNING.jumpBufferMs);
const DASH_TICKS = msToTicks(TUNING.dashMs);

export function createPlayer(id: number, x: number, y: number): PlayerState {
  return {
    id, pos: { x, y }, prevPos: { x, y }, vel: { x: 0, y: 0 },
    facing: 1, aim: { x: 1, y: 0 },
    locomotion: { kind: 'idle' }, combat: { kind: 'ready' },
    hp: TUNING.playerMaxHpStandard, alive: true, grounded: false,
    coyoteTicks: 0, jumpBufferTicks: 0, jumpCutApplied: false,
    dashCooldownTicks: 0, deflectCooldownTicks: 0, fireCooldownTicks: 0,
    invulnTicks: 0, weapons: ['blaster', null], activeSlot: 0,
    offscreenTicks: 0, reviveProgressTicks: 0, respawnTicks: 0, deathCheckpoint: -1, score: 0, spriteW: 32, spriteH: 48,
  };
}

function activeWeapon(p: PlayerState) {
  const id = p.weapons[p.activeSlot] ?? p.weapons[0];
  return WEAPONS[id];
}

function computeAim(p: PlayerState, input: PlayerInput): void {
  // Aim-lock: movement keys aim while rooted. Otherwise aim follows
  // facing + vertical input; airborne down-aim is allowed.
  const mx = input.moveX;
  const my = input.moveY;
  if (input.aimLockHeld) {
    if (mx !== 0 || my !== 0) { p.aim.x = mx; p.aim.y = my; if (mx !== 0) p.facing = mx > 0 ? 1 : -1; }
    return;
  }
  if (mx !== 0) p.facing = mx > 0 ? 1 : -1;
  if (my < 0) { p.aim.x = mx; p.aim.y = -1; }
  else if (my > 0 && !p.grounded) { p.aim.x = mx; p.aim.y = 1; }
  else { p.aim.x = p.facing; p.aim.y = 0; }
  if (p.aim.x === 0 && p.aim.y === 0) { p.aim.x = p.facing; p.aim.y = 0; }
  if (p.aim.x !== 0 && mx === 0 && my !== 0) p.aim.x = 0; // pure up/down aim
}

function fireWeapon(world: WorldState, p: PlayerState): void {
  const def = activeWeapon(p);
  const cx = p.pos.x + p.spriteW / 2;
  const cy = p.pos.y + p.spriteH / 2;
  const base = Math.atan2(p.aim.y, p.aim.x);
  const n = def.pellets;
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : (i / (n - 1) - 0.5) * 2;
    const ang = base + t * def.spreadRad * 2;
    let vx = Math.cos(ang) * def.projectileSpeed;
    let vy = Math.sin(ang) * def.projectileSpeed;
    if (def.id === 'arc') { vy -= 190; vx *= 0.92; } // lobbed arc toward elevated cover
    spawnProjectile(world.projectiles, {
      x: cx + p.aim.x * 20, y: cy + p.aim.y * 14, vx, vy,
      damage: def.damage, fromPlayer: true, ownerId: p.id, weapon: def.id,
      piercing: def.piercing, gravityScale: def.gravityScale, aoeRadius: def.aoeRadius,
      ...(def.lifeTicks !== undefined ? { lifeTicks: def.lifeTicks } : {}),
    });
  }
  p.fireCooldownTicks = msToTicks(def.cooldownMs);
  p.combat = { kind: 'firing', ticksLeft: 4 };
  world.events.push({ type: 'WEAPON_FIRE', playerId: p.id, weapon: def.id, x: cx, y: cy });
}

function tryDeflect(world: WorldState, p: PlayerState): void {
  // Deflect any enemy projectile inside range and the aim cone; reflected
  // shots become player-owned and fly along the player's aim.
  const cx = p.pos.x + p.spriteW / 2;
  const cy = p.pos.y + p.spriteH / 2;
  for (const pr of world.projectiles) {
    if (!pr.active || pr.fromPlayer) continue;
    const dx = pr.pos.x - cx; const dy = pr.pos.y - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > TUNING.deflectRange + 8) continue;
    const dot = dist === 0 ? 1 : (dx * p.aim.x + dy * p.aim.y) / dist;
    if (dot < TUNING.deflectArcDot && dist > 10) continue;
    pr.fromPlayer = true; pr.ownerId = p.id; pr.deflected = true; pr.weapon = 'blaster';
    // Parry-core orbs are THE counterplay shot: they come back at 18.
    pr.damage = pr.visual === 'parry_core' ? 18 : Math.max(1, pr.damage);
    const sp = Math.max(520, Math.hypot(pr.vel.x, pr.vel.y));
    pr.vel.x = p.aim.x * sp; pr.vel.y = p.aim.y * sp;
    if (pr.vel.x === 0 && pr.vel.y === 0) pr.vel.x = p.facing * sp;
    world.events.push({ type: 'PARRY_DEFLECT', playerId: p.id, x: pr.pos.x, y: pr.pos.y });
  }
}

export function damagePlayer(world: WorldState, p: PlayerState, damage: number): void {
  if (!p.alive || p.invulnTicks > 0 || p.locomotion.kind === 'downed') return;
  if (world.mode === 'classic') p.hp = 0; else p.hp -= damage;
  world.events.push({ type: 'PLAYER_HIT', playerId: p.id, hpLeft: Math.max(0, p.hp) });
  if (p.hp <= 0) {
    // Death drops one weapon tier instead of stranding the player (spec).
    const cur = activeWeapon(p);
    if (cur.tier > 0) p.weapons[p.activeSlot] = 'spread' in WEAPONS && cur.tier > 1 ? 'spread' : 'blaster';
    const partnerAlive = world.players.some((q) => q.id !== p.id && q.alive && q.locomotion.kind !== 'downed');
    if (world.playerCount >= 2 && partnerAlive) {
      p.locomotion = { kind: 'downed', ticksLeft: msToTicks(TUNING.reviveWindowMs) };
      p.combat = { kind: 'ready' };
      p.vel.x = 0; p.vel.y = 0;
      world.events.push({ type: 'PLAYER_DOWNED', playerId: p.id });
    } else {
      p.alive = false;
      p.deathCheckpoint = world.checkpointIndex;
    }
  } else {
    p.combat = { kind: 'hitstun', ticksLeft: 6 };
    p.invulnTicks = msToTicks(650);
  }
}

export function stepPlayer(world: WorldState, p: PlayerState, input: PlayerInput): void {
  p.prevPos.x = p.pos.x; p.prevPos.y = p.pos.y;
  if (p.fireCooldownTicks > 0) p.fireCooldownTicks--;
  if (p.dashCooldownTicks > 0) p.dashCooldownTicks--;
  if (p.deflectCooldownTicks > 0) p.deflectCooldownTicks--;
  if (p.invulnTicks > 0) p.invulnTicks--;
  if (p.combat.kind === 'firing' || p.combat.kind === 'hitstun' || p.combat.kind === 'melee_deflect') {
    if (p.combat.ticksLeft > 1) p.combat = { ...p.combat, ticksLeft: p.combat.ticksLeft - 1 };
    else p.combat = { kind: 'ready' };
  }

  if (p.locomotion.kind === 'downed') {
    if (p.locomotion.ticksLeft > 1) p.locomotion = { kind: 'downed', ticksLeft: p.locomotion.ticksLeft - 1 };
    else { p.alive = false; p.deathCheckpoint = world.checkpointIndex; p.locomotion = { kind: 'idle' }; }
    return;
  }
  if (!p.alive) return;

  computeAim(p, input);

  // --- Jump buffer + coyote ---
  if (input.jumpPressed) p.jumpBufferTicks = BUFFER;
  else if (p.jumpBufferTicks > 0) p.jumpBufferTicks--;
  if (p.grounded) { p.coyoteTicks = COYOTE; p.jumpCutApplied = false; }
  else if (p.coyoteTicks > 0) p.coyoteTicks--;

  const dropWanted = input.moveY > 0 && input.jumpPressed && p.grounded;
  const standingOnOneWay = world.platforms.some((pl) => pl.oneWay &&
    Math.abs(p.pos.y + p.spriteH - pl.rect.y) < 3 &&
    p.pos.x + p.spriteW > pl.rect.x && p.pos.x < pl.rect.x + pl.rect.w);

  if (dropWanted && standingOnOneWay) {
    p.locomotion = { kind: 'drop_through', ticksLeft: 12 };
    p.pos.y += 4; p.grounded = false; p.jumpBufferTicks = 0;
  } else if (p.jumpBufferTicks > 0 && (p.grounded || p.coyoteTicks > 0)) {
    p.vel.y = -TUNING.jumpVelocity;
    p.grounded = false; p.coyoteTicks = 0; p.jumpBufferTicks = 0;
    p.locomotion = { kind: 'jump', rising: true };
  }

  // Variable jump height: release -> cut upward velocity once.
  if (!input.jumpHeld && p.vel.y < 0 && !p.jumpCutApplied) {
    p.vel.y *= TUNING.jumpCutMultiplier;
    p.jumpCutApplied = true;
  }

  // --- Dash (180 ms, i-frames, momentum decay after) ---
  if (input.dashPressed && p.dashCooldownTicks <= 0 && p.locomotion.kind !== 'dash') {
    p.locomotion = { kind: 'dash', ticksLeft: DASH_TICKS };
    p.dashCooldownTicks = msToTicks(TUNING.dashCooldownMs);
    p.invulnTicks = Math.max(p.invulnTicks, DASH_TICKS);
    const dir = input.moveX !== 0 ? input.moveX : p.facing;
    p.vel.x = dir * TUNING.dashSpeed;
    if (!p.grounded) p.vel.y = Math.min(p.vel.y, 0);
  }

  // --- Horizontal movement ---
  const dashing = p.locomotion.kind === 'dash';
  if (dashing && p.locomotion.kind === 'dash') {
    if (p.locomotion.ticksLeft > 1) p.locomotion = { kind: 'dash', ticksLeft: p.locomotion.ticksLeft - 1 };
    else p.locomotion = { kind: p.grounded ? 'idle' : 'jump', rising: false } as PlayerState['locomotion'];
  } else if (!input.aimLockHeld) {
    const control = p.grounded ? 1 : TUNING.airControl;
    const target = input.moveX * TUNING.moveSpeed * control;
    // Snappy ground control; in air, accelerate toward target.
    p.vel.x = p.grounded ? target : p.vel.x + Math.sign(target - p.vel.x) * Math.min(Math.abs(target - p.vel.x), 42);
    if (p.grounded && p.vel.x !== 0 && p.locomotion.kind !== 'jump') {
      // post-dash momentum decay is implicit: ground control snaps to input
    }
  } else {
    p.vel.x = 0;
  }

  // --- Gravity ---
  p.vel.y += TUNING.gravity * (1 / 60);
  if (p.vel.y > 980) p.vel.y = 980;

  // --- Integrate + collide ---
  const prevFeet = p.pos.y + p.spriteH;
  p.pos.x += p.vel.x / 60;
  p.pos.y += p.vel.y / 60;
  const body = playerBody(p);
  const dropThrough = p.locomotion.kind === 'drop_through';
  if (p.locomotion.kind === 'drop_through') {
    if (p.locomotion.ticksLeft > 1) p.locomotion = { kind: 'drop_through', ticksLeft: p.locomotion.ticksLeft - 1 };
    else p.locomotion = { kind: 'jump', rising: false };
  }
  const vres = resolveVertical({ ...body, y: p.pos.y }, prevFeet, p.vel.y, world.platforms, dropThrough);
  p.pos.y = vres.y;
  if (vres.grounded) { p.grounded = true; if (p.vel.y > 0) p.vel.y = 0; }
  else p.grounded = false;
  const hBody = playerBody(p);
  const nx = resolveHorizontal(hBody, world.platforms);
  p.pos.x += nx - hBody.x;
  if (p.pos.x < 0) p.pos.x = 0;
  if (p.pos.x > world.levelLength - p.spriteW) p.pos.x = world.levelLength - p.spriteW;

  // --- Locomotion label ---
  if (p.locomotion.kind !== 'dash' && p.locomotion.kind !== 'drop_through') {
    if (!p.grounded) p.locomotion = { kind: 'jump', rising: p.vel.y < 0 };
    else if (input.moveY > 0 && !input.aimLockHeld) p.locomotion = { kind: 'crouch' };
    else if (input.moveX !== 0 && !input.aimLockHeld) p.locomotion = { kind: 'run' };
    else p.locomotion = { kind: 'idle' };
  }

  // --- Combat: swap, deflect (own cooldown), fire ---
  if (input.swapPressed && p.weapons[1] !== null) p.activeSlot = p.activeSlot === 0 ? 1 : 0;
  if (input.deflectPressed && p.deflectCooldownTicks <= 0 && p.combat.kind !== 'hitstun') {
    p.combat = { kind: 'melee_deflect', ticksLeft: 6 };
    p.deflectCooldownTicks = msToTicks(TUNING.deflectCooldownMs);
  }
  // The parry window is the full 6 ticks of melee_deflect, not just the
  // press tick: a bullet entering range mid-swing is still deflected.
  if (p.combat.kind === 'melee_deflect') tryDeflect(world, p);
  if (input.fireHeld && p.fireCooldownTicks <= 0 && p.combat.kind !== 'hitstun' && p.combat.kind !== 'melee_deflect') {
    fireWeapon(world, p);
  }
}
