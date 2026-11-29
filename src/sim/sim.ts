// World orchestration: createWorld + the pure step(world, inputs, dt).
// dt is accepted for the contract but the sim is fixed at 60 Hz — callers
// accumulate real time and call step once per FIXED_DT (see main.ts).
import { STAGE1_CHECKPOINTS, STAGE1_ENEMIES, STAGE1_LENGTH, STAGE1_PICKUPS, STAGE1_PLATFORMS, GROUND_Y } from '../data/stage1';
import { TUNING } from '../data/tuning';
import { FIXED_DT, msToTicks } from './constants';
import { aabbOverlap, enemyAabb, playerHurtbox, pointInAabb } from './collision';
import { createEnemy, damageEnemy, stepEnemy } from './enemies';
import { createPlayer, damagePlayer, stepPlayer } from './player';
import { createProjectilePool } from './projectiles';
import type { DifficultyMode, PlayerInput, PlayerState, WorldState } from './types';
import { NEUTRAL_INPUT } from './types';

export { FIXED_DT };

export interface CreateOpts {
  mode?: DifficultyMode;
  playerCount?: 1 | 2 | 3 | 4;
  seed?: number;
}

export function createWorld(opts: CreateOpts = {}): WorldState {
  const playerCount = opts.playerCount ?? 1;
  const world: WorldState = {
    tick: 0, timeMs: 0, mode: opts.mode ?? 'standard', playerCount,
    players: [createPlayer(0, 80, GROUND_Y - 48)],
    enemies: [], projectiles: createProjectilePool(), pickups: [],
    platforms: STAGE1_PLATFORMS.map((p) => ({ rect: { ...p.rect }, oneWay: p.oneWay })),
    camera: { x: 0, y: 0, w: TUNING.viewportW, h: TUNING.viewportH },
    events: [], rngState: (opts.seed ?? 1337) | 0,
    score: 0, checkpointX: 40, checkpointIndex: -1,
    stageComplete: false, bossDefeated: false, gameOver: false,
    hitStopTicks: 0, graceTicks: msToTicks(TUNING.spawnGraceMs), shakeTicks: 0, levelLength: STAGE1_LENGTH,
  };
  // Staggered spawns on the starting platform: 80, 116, 152, 188.
  for (let i = 1; i < playerCount; i++) world.players.push(createPlayer(i, 80 + i * 36, GROUND_Y - 48));
  STAGE1_ENEMIES.forEach((s, i) => world.enemies.push(createEnemy(i + 1, s.kind, s.x, s.y, playerCount)));
  STAGE1_PICKUPS.forEach((s, i) => {
    world.pickups.push({ id: i + 1, pos: { x: s.x, y: s.y }, weapon: s.weapon, active: true, paired: s.paired ?? false });
    // Paired pickups: one per player (up to 4), spaced 36 px so nobody fights over weapons.
    if (s.paired && playerCount >= 2) {
      for (let k = 1; k < Math.min(playerCount, 4); k++) {
        world.pickups.push({ id: 100 * k + i, pos: { x: s.x + 36 * k, y: s.y }, weapon: s.weapon, active: true, paired: true });
      }
    }
  });
  return world;
}

/** Arc-grenade splash: every living enemy inside aoeRadius takes full damage. */
function explodeAoe(world: WorldState, pr: WorldState['projectiles'][number]): void {
  for (const e of world.enemies) {
    if (!e.alive) continue;
    const d = Math.hypot(e.pos.x + e.w / 2 - pr.pos.x, e.pos.y + e.h / 2 - pr.pos.y);
    if (d <= pr.aoeRadius + e.w / 2) damageEnemy(world, e, pr.damage, true);
  }
  world.hitStopTicks = Math.max(world.hitStopTicks, 2);
  world.shakeTicks = Math.max(world.shakeTicks, 4);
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
    // Hit solid platforms (bullets die on walls/ground; arc grenades explode).
    let hitWall = false;
    for (const plat of world.platforms) {
      if (plat.oneWay) continue;
      if (pointInAabb(pr.pos.x, pr.pos.y, plat.rect)) { hitWall = true; break; }
    }
    if (pr.fromPlayer) {
      let consumed = false;
      for (const e of world.enemies) {
        if (!e.alive) continue;
        if (pr.hitIds.includes(e.id)) continue; // piercing: each enemy at most once per shot
        if (!pointInAabb(pr.pos.x, pr.pos.y, enemyAabb(e))) continue;
        pr.hitIds.push(e.id);
        if (pr.aoeRadius > 0) {
          explodeAoe(world, pr);
          consumed = true; break;
        }
        damageEnemy(world, e, pr.damage, pr.piercing || pr.deflected || pr.weapon === 'laser');
        world.hitStopTicks = Math.max(world.hitStopTicks, 2); // 2-3 frame hit-stop
        world.shakeTicks = Math.max(world.shakeTicks, 3);
        if (!pr.piercing) { consumed = true; break; }
      }
      if (!consumed && hitWall && pr.aoeRadius > 0) {
        explodeAoe(world, pr); // grenades splash on floors/walls too, not only on direct hits
        consumed = true;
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

/**
 * Contact damage: a living enemy overlapping the player's (forgiving)
 * hurtbox deals 1 damage. damagePlayer() respects invulnTicks, so dash
 * i-frames pass straight through a charging runner unharmed.
 */
function stepContactDamage(world: WorldState): void {
  for (const p of world.players) {
    if (!p.alive || p.locomotion.kind === 'downed') continue;
    const hb = playerHurtbox(p);
    for (const e of world.enemies) {
      if (!e.alive) continue;
      if (aabbOverlap(hb, enemyAabb(e))) {
        damagePlayer(world, p, 1);
        break; // one contact hit per player per tick (hitstun i-frames gate the rest)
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
        // Two-slot inventory: fill reserve if empty, else replace reserve.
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
  for (const p of world.players) {
    // Mid-battle revive: any living, non-downed teammate within radius
    // channels; multiple helpers stack but cap at 1.5x so it stays tense.
    if (p.locomotion.kind === 'downed') {
      let channels = 0;
      let firstPartner: PlayerState | null = null;
      for (const q of world.players) {
        if (q.id === p.id || !q.alive || q.locomotion.kind === 'downed') continue;
        if (Math.hypot(q.pos.x - p.pos.x, q.pos.y - p.pos.y) <= TUNING.reviveRadius) {
          channels++;
          firstPartner ??= q;
        }
      }
      if (channels > 0 && firstPartner) {
        p.reviveProgressTicks += Math.min(channels, 1.5);
        if (p.reviveProgressTicks >= msToTicks(TUNING.reviveChannelMs)) {
          p.locomotion = { kind: 'idle' };
          p.hp = 1; p.alive = true;
          p.invulnTicks = msToTicks(1000);
          p.reviveProgressTicks = 0;
          world.events.push({ type: 'PLAYER_REVIVED', playerId: p.id, byId: firstPartner.id });
        }
      } else if (p.reviveProgressTicks > 0) p.reviveProgressTicks--;
    }
    // No screen-drag deaths: snagged behind camera > 2 s -> drop-pod onto
    // the nearest living lead teammate.
    if (p.alive && p.locomotion.kind !== 'downed') {
      if (p.pos.x + p.spriteW < world.camera.x - 8) p.offscreenTicks++;
      else p.offscreenTicks = 0;
      if (p.offscreenTicks >= msToTicks(TUNING.catchUpLagMs)) {
        let lead: PlayerState | null = null;
        for (const q of world.players) {
          if (q.id === p.id || !q.alive || q.locomotion.kind === 'downed') continue;
          if (!lead || q.pos.x > lead.pos.x) lead = q;
        }
        if (lead) {
          p.pos.x = lead.pos.x + 40; p.pos.y = lead.pos.y - 10;
          p.prevPos.x = p.pos.x; p.prevPos.y = p.pos.y;
          p.vel.x = 0; p.vel.y = 0;
          p.invulnTicks = msToTicks(1200);
          p.offscreenTicks = 0;
          world.events.push({ type: 'DROP_POD', playerId: p.id, x: p.pos.x, y: p.pos.y });
        }
      }
    }
  }
}

function stepRespawns(world: WorldState): void {
  for (const p of world.players) {
    if (p.alive || p.locomotion.kind === 'downed') continue;
    // Someone still standing (alive and not downed) keeps the run alive;
    // GAME_OVER only when zero players are standing.
    const anyStanding = world.players.some((q) => q.alive && q.locomotion.kind !== 'downed');
    if (world.playerCount >= 2 && !anyStanding) { if (!world.gameOver) { world.gameOver = true; world.events.push({ type: 'GAME_OVER' }); } continue; }
    // Co-op bleed-out: a dead player stays out until a living teammate
    // reaches a NEW checkpoint — no free auto-respawn, no life-stealing.
    if (world.playerCount >= 2 && world.checkpointIndex <= p.deathCheckpoint) continue;
    if (world.playerCount === 1) {
      if (world.mode === 'classic') { if (!world.gameOver) { world.gameOver = true; world.events.push({ type: 'GAME_OVER' }); } continue; }
    }
    // Standard: respawn at checkpoint in < 0.5 s.
    p.respawnTicks++;
    if (p.respawnTicks >= msToTicks(TUNING.respawnMs)) {
      p.alive = true;
      p.hp = TUNING.playerMaxHpStandard;
      p.pos.x = world.checkpointX; p.pos.y = GROUND_Y - 48;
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
  // Shared camera: follow the lead (rightmost living) player, clamped to stage.
  let lead = 0;
  for (const p of world.players) if (p.alive && p.pos.x > lead) lead = p.pos.x;
  const target = lead - TUNING.viewportW * 0.38;
  const maxX = world.levelLength - TUNING.viewportW;
  // Camera never scrolls backwards (classic run-and-gun rule) except on respawn.
  world.camera.x = Math.max(world.camera.x, Math.min(Math.max(0, target), Math.max(0, maxX)));
  if (lead < world.camera.x) world.camera.x = Math.max(0, lead - 60);
}

function stepCheckpoints(world: WorldState): void {
  let lead = 0;
  for (const p of world.players) if (p.alive && p.pos.x > lead) lead = p.pos.x;
  STAGE1_CHECKPOINTS.forEach((cx, i) => {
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
  if (world.hitStopTicks > 0) { world.hitStopTicks--; world.tick++; return; } // hit-stop freezes sim briefly
  world.tick++;
  world.timeMs += FIXED_DT * 1000;
  const list = inputs.length > 0 ? inputs : [NEUTRAL_INPUT];
  world.players.forEach((p, i) => stepPlayer(world, p, list[i] ?? NEUTRAL_INPUT));
  // Spawn grace: enemies hold position for the first seconds of a run so
  // nobody gets killed standing on the spawn point.
  if (world.graceTicks > 0) world.graceTicks--;
  else for (const e of [...world.enemies]) stepEnemy(world, e);
  world.enemies = world.enemies.filter((e) => e.alive);
  stepContactDamage(world);
  stepProjectiles(world);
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
