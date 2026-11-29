// World orchestration: createWorld + the pure step(world, inputs, dt).
// dt is accepted for the contract but the sim is fixed at 60 Hz — callers
// accumulate real time and call step once per FIXED_DT (see main.ts).
import { getStage } from '../data/stages';
import { TUNING } from '../data/tuning';
import { FIXED_DT, msToTicks } from './constants';
import { aabbOverlap, enemyAabb, playerHurtbox, pointInAabb } from './collision';
import { createEnemy, damageEnemy, stepEnemy } from './enemies';
import { createPlayer, damagePlayer, stepPlayer } from './player';
import { createProjectilePool } from './projectiles';
import type { DifficultyMode, PlayerCount, PlayerInput, Projectile, WorldState } from './types';
import { NEUTRAL_INPUT } from './types';

export { FIXED_DT };

export interface CreateOpts {
  stageId?: number;
  mode?: DifficultyMode;
  playerCount?: PlayerCount;
  seed?: number;
}

export function createWorld(opts: CreateOpts = {}): WorldState {
  const stage = getStage(opts.stageId ?? 1);
  const playerCount: PlayerCount = opts.playerCount ?? 1;
  const players = Array.from({ length: playerCount }, (_, i) =>
    createPlayer(i, 80 + i * 36, stage.groundY - 48),
  );
  const world: WorldState = {
    stageId: stage.id,
    tick: 0, timeMs: 0, mode: opts.mode ?? 'standard', playerCount,
    players,
    enemies: [], projectiles: createProjectilePool(), pickups: [],
    platforms: stage.platforms.map((p) => ({ rect: { ...p.rect }, oneWay: p.oneWay })),
    camera: { x: 0, y: 0, w: TUNING.viewportW, h: TUNING.viewportH },
    events: [], rngState: (opts.seed ?? 1337) | 0,
    score: 0, checkpointX: 40, checkpointIndex: -1,
    stageComplete: false, bossDefeated: false, gameOver: false,
    hitStopTicks: 0, graceTicks: msToTicks(TUNING.spawnGraceMs), shakeTicks: 0, levelLength: stage.length,
  };
  stage.enemies.forEach((s, i) => {
    const e = createEnemy(i + 1, s.kind, s.x, s.y, playerCount, stage.bossHpBonus);
    world.enemies.push(e);
  });
  stage.pickups.forEach((s, i) => {
    const copies = s.paired ? Math.min(playerCount, 4) : 1;
    for (let c = 0; c < copies; c++) {
      world.pickups.push({
        id: i + 1 + c * 100,
        pos: { x: s.x + c * 36, y: s.y },
        weapon: s.weapon,
        active: true,
        paired: s.paired ?? false,
      });
    }
  });
  return world;
}

function explodeAoe(world: WorldState, pr: Projectile): void {
  for (const e2 of world.enemies) {
    if (!e2.alive) continue;
    const d = Math.hypot(e2.pos.x + e2.w / 2 - pr.pos.x, e2.pos.y + e2.h / 2 - pr.pos.y);
    if (d <= pr.aoeRadius + e2.w / 2) damageEnemy(world, e2, pr.damage, true);
  }
}

function stepProjectiles(world: WorldState): void {
  for (const pr of world.projectiles) {
    if (!pr.active) continue;
    pr.prevPos.x = pr.pos.x; pr.prevPos.y = pr.pos.y;
    pr.vel.y += TUNING.gravity * pr.gravityScale / 60;
    pr.pos.x += pr.vel.x / 60;
    pr.pos.y += pr.vel.y / 60;
    if (--pr.lifeTicks <= 0 || pr.pos.y > 620 || pr.pos.x < world.camera.x - 200 || pr.pos.x > world.camera.x + world.camera.w + 400) {
      pr.active = false; continue;
    }
    let hitWall = false;
    for (const plat of world.platforms) {
      if (plat.oneWay) continue;
      if (pointInAabb(pr.pos.x, pr.pos.y, plat.rect)) { hitWall = true; break; }
    }
    if (pr.fromPlayer) {
      let consumed = false;
      for (const e of world.enemies) {
        if (!e.alive) continue;
        if (!pointInAabb(pr.pos.x, pr.pos.y, enemyAabb(e))) continue;
        if (pr.piercing && pr.hitIds.includes(e.id)) continue;
        if (pr.aoeRadius > 0) {
          explodeAoe(world, pr);
          consumed = true; break;
        }
        if (pr.piercing) pr.hitIds.push(e.id);
        damageEnemy(world, e, pr.damage, pr.piercing || pr.deflected || pr.weapon === 'laser');
        world.hitStopTicks = Math.max(world.hitStopTicks, 2);
        world.shakeTicks = Math.max(world.shakeTicks, 3);
        if (!pr.piercing) { consumed = true; break; }
      }
      if (!consumed && hitWall && pr.aoeRadius > 0) {
        explodeAoe(world, pr);
        world.shakeTicks = Math.max(world.shakeTicks, 3);
      }
      if (consumed || hitWall) pr.active = false;
    } else {
      if (hitWall) { pr.active = false; continue; }
      for (const p of world.players) {
        if (!p.alive || p.locomotion.kind === 'downed') continue;
        if (pointInAabb(pr.pos.x, pr.pos.y, playerHurtbox(p))) {
          damagePlayer(world, p, pr.damage);
          pr.active = false;
          break;
        }
      }
    }
  }
}

function stepContactDamage(world: WorldState): void {
  for (const p of world.players) {
    if (!p.alive || p.invulnTicks > 0 || p.locomotion.kind === 'downed') continue;
    const hurt = playerHurtbox(p);
    for (const e of world.enemies) {
      if (!e.alive) continue;
      if (aabbOverlap(hurt, enemyAabb(e))) {
        damagePlayer(world, p, 1);
        break;
      }
    }
  }
}

function stepPickups(world: WorldState): void {
  for (const pk of world.pickups) {
    if (!pk.active) continue;
    for (const p of world.players) {
      if (!p.alive || p.locomotion.kind === 'downed') continue;
      const box = { x: p.pos.x, y: p.pos.y, w: p.spriteW, h: p.spriteH };
      if (aabbOverlap(box, { x: pk.pos.x, y: pk.pos.y, w: 24, h: 24 })) {
        if (p.weapons[1] === null) { p.weapons[1] = pk.weapon; p.activeSlot = 1; }
        else p.weapons[1] = pk.weapon;
        pk.active = false;
        world.events.push({ type: 'WEAPON_PICKUP', playerId: p.id, weapon: pk.weapon });
        break;
      }
    }
  }
}

function stepCoop(world: WorldState): void {
  if (world.playerCount < 2) return;
  // Find rightmost living, non-downed lead teammate for drop-pod catch-up.
  let leadTeammate = world.players.find((q) => q.alive && q.locomotion.kind !== 'downed') ?? null;
  for (const q of world.players) {
    if (q.alive && q.locomotion.kind !== 'downed' && (!leadTeammate || q.pos.x > leadTeammate.pos.x)) {
      leadTeammate = q;
    }
  }

  for (const p of world.players) {
    // Mid-battle revive: any living teammate within radius channels revive (capped at 1.5x for 2+ helpers).
    if (p.locomotion.kind === 'downed') {
      const helpers = world.players.filter((q) =>
        q.id !== p.id && q.alive && q.locomotion.kind !== 'downed' &&
        Math.hypot(q.pos.x - p.pos.x, q.pos.y - p.pos.y) <= TUNING.reviveRadius,
      );
      if (helpers.length > 0) {
        const rate = helpers.length >= 2 ? 1.5 : 1;
        p.reviveProgressTicks += rate;
        if (p.reviveProgressTicks >= msToTicks(TUNING.reviveChannelMs)) {
          p.locomotion = { kind: 'idle' };
          p.hp = 1; p.alive = true;
          p.invulnTicks = msToTicks(1000);
          p.reviveProgressTicks = 0;
          world.events.push({ type: 'PLAYER_REVIVED', playerId: p.id, byId: helpers[0]!.id });
        }
      } else if (p.reviveProgressTicks > 0) {
        p.reviveProgressTicks = Math.max(0, p.reviveProgressTicks - 1);
      }
    }
    // No screen-drag deaths: snagged behind camera > 2 s -> drop-pod onto lead teammate.
    if (p.alive && p.locomotion.kind !== 'downed' && leadTeammate && leadTeammate.id !== p.id) {
      if (p.pos.x + p.spriteW < world.camera.x - 8) p.offscreenTicks++;
      else p.offscreenTicks = 0;
      if (p.offscreenTicks >= msToTicks(TUNING.catchUpLagMs)) {
        p.pos.x = Math.min(world.levelLength - p.spriteW, leadTeammate.pos.x + 28);
        p.pos.y = leadTeammate.pos.y - 10;
        p.prevPos.x = p.pos.x; p.prevPos.y = p.pos.y;
        p.vel.x = 0; p.vel.y = 0;
        p.invulnTicks = msToTicks(1200);
        p.offscreenTicks = 0;
        world.events.push({ type: 'DROP_POD', playerId: p.id, x: p.pos.x, y: p.pos.y });
      }
    }
  }
}

function stepRespawns(world: WorldState): void {
  const stage = getStage(world.stageId);
  const anyActive = world.players.some((q) => q.alive && q.locomotion.kind !== 'downed');
  const anyDowned = world.players.some((q) => q.locomotion.kind === 'downed');
  if (world.playerCount >= 2 && !anyActive && !anyDowned) {
    if (!world.gameOver) { world.gameOver = true; world.events.push({ type: 'GAME_OVER' }); }
    return;
  }

  for (const p of world.players) {
    if (p.alive || p.locomotion.kind === 'downed') continue;
    // Co-op bleed-out: a dead teammate stays out until survivors reach a NEW checkpoint.
    if (world.playerCount >= 2 && world.checkpointIndex <= p.deathCheckpoint) continue;
    if (world.playerCount === 1 && world.mode === 'classic') {
      if (!world.gameOver) { world.gameOver = true; world.events.push({ type: 'GAME_OVER' }); }
      continue;
    }
    p.respawnTicks++;
    if (p.respawnTicks >= msToTicks(TUNING.respawnMs)) {
      p.alive = true;
      p.hp = world.mode === 'classic' ? 1 : TUNING.playerMaxHpStandard;
      p.pos.x = world.checkpointX + p.id * 24; p.pos.y = stage.groundY - 48;
      p.prevPos.x = p.pos.x; p.prevPos.y = p.pos.y;
      p.vel.x = 0; p.vel.y = 0;
      p.invulnTicks = msToTicks(1500);
      p.respawnTicks = 0;
      p.locomotion = { kind: 'idle' };
      world.events.push({ type: 'PLAYER_RESPAWNED', playerId: p.id });
    }
  }
}

function stepCamera(world: WorldState): void {
  let lead = 0;
  for (const p of world.players) if (p.alive && p.pos.x > lead) lead = p.pos.x;
  const target = lead - TUNING.viewportW * 0.38;
  const maxX = world.levelLength - TUNING.viewportW;
  world.camera.x = Math.max(world.camera.x, Math.min(Math.max(0, target), Math.max(0, maxX)));
  if (lead < world.camera.x) world.camera.x = Math.max(0, lead - 60);
}

function stepCheckpoints(world: WorldState): void {
  const stage = getStage(world.stageId);
  let lead = 0;
  for (const p of world.players) if (p.alive && p.pos.x > lead) lead = p.pos.x;
  stage.checkpoints.forEach((cx, i) => {
    if (lead >= cx && world.checkpointIndex < i) {
      world.checkpointIndex = i;
      world.checkpointX = cx - 60;
      world.events.push({ type: 'CHECKPOINT', index: i, x: cx });
    }
  });
}

export function step(world: WorldState, inputs: PlayerInput[]): void {
  world.events.length = 0;
  if (world.gameOver || world.stageComplete) { world.tick++; return; }
  if (world.hitStopTicks > 0) { world.hitStopTicks--; world.tick++; return; }
  world.tick++;
  world.timeMs += FIXED_DT * 1000;
  const list = inputs.length > 0 ? inputs : [NEUTRAL_INPUT];
  world.players.forEach((p, i) => stepPlayer(world, p, list[i] ?? NEUTRAL_INPUT));
  // Spawn grace: enemies hold position for the first seconds of a run so
  // nobody gets killed standing on the spawn point.
  if (world.graceTicks > 0) world.graceTicks--;
  else for (const e of [...world.enemies]) stepEnemy(world, e);
  world.enemies = world.enemies.filter((e) => e.alive);
  stepProjectiles(world);
  stepContactDamage(world);
  stepPickups(world);
  stepCoop(world);
  stepRespawns(world);
  stepCamera(world);
  stepCheckpoints(world);
  if (world.shakeTicks > 0) world.shakeTicks--;
}

/** Deterministic hash for replay/determinism tests. */
export function hashWorld(world: WorldState): string {
  let h = 2166136261 >>> 0;
  const mix = (n: number) => { h ^= (n | 0); h = Math.imul(h, 16777619); };
  mix(world.tick); mix(world.score); mix(world.rngState);
  for (const p of world.players) { mix(Math.round(p.pos.x * 10)); mix(Math.round(p.pos.y * 10)); mix(p.hp); mix(p.alive ? 1 : 0); }
  for (const e of world.enemies) { mix(e.id); mix(Math.round(e.pos.x * 10)); mix(e.hp); }
  return (h >>> 0).toString(16);
}
