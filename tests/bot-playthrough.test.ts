// Full-stage bot playthrough: a headless player that walks right, shoots
// everything, dodges aimed fire, and (in Standard) respawns at checkpoints.
// Proves the stage is completable start -> boss kill with no human input.
// This is a balance/behaviour probe, not a difficulty claim: the bot is
// deliberately clumsy (no pixel-perfect dodging), so if it can clear the
// stage, a human can too. It also pins the boss as killable at all.
import { describe, expect, it } from 'vitest';
import { createWorld, step } from '../src/sim/sim';
import { NEUTRAL_INPUT, type PlayerInput, type WorldState } from '../src/sim/types';

const inp = (p: Partial<PlayerInput>): PlayerInput => ({ ...NEUTRAL_INPUT, ...p });

interface BotState {
  strafeDir: 1 | -1;
  strafeUntil: number;
  jumpHeldUntil: number;
  lastX: number;
  stuckTicks: number;
}

function botInput(world: WorldState, st: BotState): PlayerInput {
  const p = world.players[0]!;
  if (!p.alive || p.locomotion.kind === 'downed') return inp({});

  const cx = p.pos.x + 16;
  const cy = p.pos.y + 24;

  // Target: the boss first, then the nearest living enemy, else walk right.
  const boss = world.enemies.find((e) => e.kind === 'boss' && e.alive);
  let target = boss ?? null;
  if (!target) {
    let best: number | null = null;
    for (const e of world.enemies) {
      if (!e.alive) continue;
      const d = Math.abs(e.pos.x + e.w / 2 - cx);
      if (best === null || d < best) { best = d; target = e; }
    }
  }

  // --- Dodge: predict enemy projectiles ~12 ticks ahead; if one will be
  // near the hurtbox, strafe (and jump if the shot is roughly level).
  let dodgeX: -1 | 0 | 1 = 0;
  let dodgeJump = false;
  let deflect = false;
  for (const pr of world.projectiles) {
    if (!pr.active || pr.fromPlayer) continue;
    const px = pr.pos.x + (pr.vel.x / 60) * 12;
    const py = pr.pos.y + (pr.vel.y / 60) * 12;
    const dx = px - cx;
    const dy = py - cy;
    if (Math.abs(dx) < 46 && Math.abs(dy) < 40) {
      if (Math.hypot(dx, dy) < 54) deflect = true;
      dodgeX = dx >= 0 ? -1 : 1;
      if (Math.abs(pr.vel.y) < 170) dodgeJump = true;
    }
  }
  if (dodgeX !== 0 && world.tick >= st.strafeUntil) {
    st.strafeDir = dodgeX === 1 ? 1 : -1;
    st.strafeUntil = world.tick + 18;
  }

  // --- Movement + aim ---
  let moveX: -1 | 0 | 1 = 0;
  let moveY: -1 | 0 | 1 = 0;
  const strafing = world.tick < st.strafeUntil;
  if (target) {
    const tx = target.pos.x + target.w / 2;
    const ty = target.pos.y + target.h / 2;
    const standoff = target.kind === 'boss' ? 250 : target.kind === 'miniboss' ? 210 : 180;
    if (strafing) {
      moveX = st.strafeDir;
    } else if (cx < tx - standoff) {
      moveX = 1;
    } else if (cx > tx + 40) {
      moveX = -1;
    } else {
      moveX = 0; // in range: plant feet and shoot
    }
    // Aim: 8-way via movement keys (aim follows facing + vertical input).
    // Only aim up when the target is WELL above — a tall boss whose centre
    // sits ~30px above the player's must be shot horizontally, and vertical
    // aim at a target is always diagonal, never pure-up (pure-up fire from a
    // planted stance sailed over the Leviathan forever in the first run).
    if (ty < cy - 70) moveY = -1;
    else if (ty > cy + 70 && !p.grounded) moveY = 1;
    else moveY = 0;
    if (moveY !== 0 && moveX === 0) moveX = tx >= cx ? 1 : -1;
    if (moveX === 0 && moveY === 0) moveX = tx >= cx ? 1 : -1; // face the target
  } else {
    moveX = 1; // no targets: advance right
  }

  // Stuck detection: walking into a solid cover block (e.g. the 48px block
  // at x=3560 in the boss arena) pins x in place. Jump over it.
  if (Math.abs(p.pos.x - st.lastX) < 0.5 && moveX !== 0) st.stuckTicks++;
  else st.stuckTicks = 0;
  st.lastX = p.pos.x;

  // Jump to dodge, or hop over ground-level threats while advancing.
  let jumpPressed = false;
  let jumpHeld = world.tick < st.jumpHeldUntil;
  if (st.stuckTicks > 20 && p.grounded) {
    jumpPressed = true;
    st.jumpHeldUntil = world.tick + 12;
    jumpHeld = true;
    st.stuckTicks = 0;
  } else if (dodgeJump && p.grounded) {
    jumpPressed = true;
    st.jumpHeldUntil = world.tick + 10;
    jumpHeld = true;
  }
  // Hop periodically while advancing so runners/turrets can't sit on us.
  if (!target && p.grounded && world.tick % 110 === 0) {
    jumpPressed = true;
    st.jumpHeldUntil = world.tick + 12;
    jumpHeld = true;
  }

  // Dash through a close aimed volley when the cooldown allows.
  const closeShot = world.projectiles.some(
    (pr) => pr.active && !pr.fromPlayer && Math.hypot(pr.pos.x - cx, pr.pos.y - cy) < 90,
  );
  const dash = closeShot && p.dashCooldownTicks <= 0 && p.locomotion.kind !== 'dash';

  return inp({
    moveX, moveY,
    jumpPressed, jumpHeld,
    fireHeld: target !== null,
    dashPressed: dash,
    deflectPressed: deflect && p.deflectCooldownTicks <= 0,
  });
}

describe('bot playthrough (Standard, 1P)', () => {
  it('clears Stage 1 start -> boss kill', () => {
    const world = createWorld({ mode: 'standard', playerCount: 1, seed: 1337 });
    const st: BotState = { strafeDir: 1, strafeUntil: 0, jumpHeldUntil: 0, lastX: 80, stuckTicks: 0 };
    let deaths = 0;
    let shots = 0;
    let hits = 0;
    let lastBossHp = -1;
    const maxTicks = 120_000; // 33 sim-minutes, far beyond a human clear
    for (let i = 0; i < maxTicks && !world.stageComplete && !world.gameOver; i++) {
      step(world, [botInput(world, st)]);
      for (const ev of world.events) {
        if (ev.type === 'PLAYER_RESPAWNED') deaths++;
        if (ev.type === 'WEAPON_FIRE') shots++;
        if (ev.type === 'HIT_CONFIRMED') hits++;
      }
      if (i % 6000 === 0) {
        const boss = world.enemies.find((e) => e.kind === 'boss');
        const p = world.players[0]!;
        if (boss) lastBossHp = boss.hp;
        console.log(
          `t=${world.tick} x=${Math.round(p.pos.x)} hp=${p.hp} score=${world.score} ` +
          `boss=${boss ? `${boss.hp}/${boss.maxHp} ph${boss.phase}` : 'dead'} deaths=${deaths} enemies=${world.enemies.length} shots=${shots} hits=${hits}`,
        );
      }
    }
    console.log(
      `FINAL t=${world.tick} complete=${world.stageComplete} score=${world.score} deaths=${deaths} lastBossHp=${lastBossHp}`,
    );
    expect(world.stageComplete).toBe(true);
    expect(world.bossDefeated).toBe(true);
  }, 180_000);
});
