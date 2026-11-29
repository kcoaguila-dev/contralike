// Entry point: fixed-timestep loop (rule 2).
// Real frame time is accumulated (spikes clamped), the sim steps at a locked
// 60 Hz, and the renderer interpolates prevPos -> currPos by the leftover alpha.
import { FIXED_DT, MAX_FRAME_SPIKE_MS, msToTicks } from './sim/constants';
import { createWorld, step } from './sim/sim';
import { createPlayer } from './sim/player';
import { TUNING } from './data/tuning';
import type { DifficultyMode, WorldState } from './sim/types';
import { InputManager, loadBindings } from './input/input';
import { Renderer } from './render/renderer';
import { SynthAudio } from './audio/synth';

const FIXED_MS = FIXED_DT * 1000;

let world: WorldState = createWorld({ mode: 'standard', playerCount: 1 });
let running = false;
let bossRush = false;

const renderer = new Renderer();
const audio = new SynthAudio();
const input = new InputManager();
const bindings = loadBindings();

const hudEl = document.getElementById('hud') as HTMLElement;
const bannerEl = document.getElementById('banner') as HTMLElement;
const titleEl = document.getElementById('title') as HTMLElement;
const endEl = document.getElementById('endcard') as HTMLElement;
const endTitle = document.getElementById('endTitle') as HTMLElement;
const endText = document.getElementById('endText') as HTMLElement;
const modeLabel = document.getElementById('modeLabel') as HTMLElement;

declare global {
  interface Window { __GAME_DEBUG__?: { world: () => WorldState; stepTicks: (n: number) => void } }
}

function start(mode: DifficultyMode, rush: boolean): void {
  bossRush = rush;
  world = createWorld({ mode, playerCount: input.p2Joined ? 2 : 1 });
  if (rush) {
    // Boss Rush harness: jump straight to the boss checkpoint/arena.
    world.checkpointX = 3220;
    world.checkpointIndex = 1;
    for (const p of world.players) { p.pos.x = 3300; p.prevPos.x = 3300; }
    world.camera.x = 3220;
    world.enemies = world.enemies.filter((e) => e.kind === 'boss');
  }
  modeLabel.textContent = mode === 'classic' ? 'CLASSIC ARCADE · 1-HIT KILL' : 'STANDARD · 3 HP';
  titleEl.classList.add('hidden');
  endEl.classList.add('hidden');
  running = true;
}

document.getElementById('startBtn')?.addEventListener('click', () => start('standard', false));
document.getElementById('classicBtn')?.addEventListener('click', () => start('classic', false));
document.getElementById('bossRushBtn')?.addEventListener('click', () => start('standard', true));
document.getElementById('againBtn')?.addEventListener('click', () => start(world.mode, bossRush));
window.addEventListener('keydown', (e) => {
  if (e.code === 'Enter' && !running) { /* P2 join flag handled by InputManager */ }
  if (e.code === 'KeyR' && (world.gameOver || world.stageComplete)) start(world.mode, bossRush);
});

function hud(): void {
  const parts = world.players.map((p) => {
    const w = p.weapons[p.activeSlot] ?? 'blaster';
    const hp = world.mode === 'classic' ? (p.alive ? '◆' : '✕') : '♥'.repeat(Math.max(0, p.hp)) + '·'.repeat(Math.max(0, 3 - p.hp));
    const state = p.locomotion.kind === 'downed' ? ' DOWNED — revive me!' : p.alive ? '' : ' …';
    return `<span class="${p.id === 1 ? 'p2' : ''}">P${p.id + 1} <b>${hp}</b> ${w.toUpperCase()}${state}</span>`;
  });
  hudEl.innerHTML = `${parts.join('')} <span>SCORE <b>${world.score}</b></span> <span>${world.stageComplete ? 'CLEAR!' : world.gameOver ? 'GAME OVER' : `CAM ${Math.round(world.camera.x)}`}</span>`;
}

let last = performance.now();
let acc = 0;
let endShown = false;

function frame(now: number): void {
  requestAnimationFrame(frame);
  let elapsed = now - last;
  last = now;
  if (elapsed > MAX_FRAME_SPIKE_MS) elapsed = MAX_FRAME_SPIKE_MS;
  if (running) {
    acc += elapsed;
    let steps = 0;
    while (acc >= FIXED_MS && steps < 5) {
      const inputs = input.sample(bindings, world.playerCount);
      // Late P2 join: Enter pressed after start adds player 2 live.
      // No throwaway world: spawn P2 directly on P1's (legal) position with
      // spawn protection, scale a living boss to co-op HP, and pair up any
      // weapon pickups still waiting ahead of the camera.
      if (input.p2Joined && world.playerCount === 1 && inputs.length > 1) {
        const p1 = world.players[0]!;
        const p2 = createPlayer(1, p1.pos.x, p1.pos.y);
        p2.invulnTicks = msToTicks(1500);
        world.players.push(p2);
        world.playerCount = 2;
        for (const e of world.enemies) {
          if (e.kind === 'boss' && e.alive) {
            e.hp = Math.round(e.hp * TUNING.bossHpCoopScale);
            e.maxHp = Math.round(e.maxHp * TUNING.bossHpCoopScale);
          }
        }
        for (const pk of [...world.pickups]) {
          if (pk.active && pk.paired && pk.pos.x > world.camera.x + world.camera.w) {
            world.pickups.push({ id: pk.id + 500, pos: { x: pk.pos.x + 44, y: pk.pos.y }, weapon: pk.weapon, active: true, paired: true });
          }
        }
        bannerEl.textContent = 'P2 JOINED';
      }
      step(world, inputs);
      // Consume the per-tick event queue: audio + particles + banner.
      for (const ev of world.events) {
        if (ev.type === 'HIT_CONFIRMED' && ev.killed) renderer.burst(ev.x, ev.y, 0xff4d2e, 8);
        if (ev.type === 'PARRY_DEFLECT') renderer.burst(ev.x, ev.y, 0x67e8f9, 6);
        if (ev.type === 'CHECKPOINT') bannerEl.textContent = 'CHECKPOINT';
        if (ev.type === 'BOSS_PHASE_CHANGE') bannerEl.textContent = `BOSS — PHASE ${ev.phase}`;
        if (ev.type === 'PLAYER_DOWNED') bannerEl.textContent = `P${ev.playerId + 1} DOWN — REVIVE!`;
        if (ev.type === 'PLAYER_REVIVED') bannerEl.textContent = `P${ev.playerId + 1} REVIVED`;
        if (ev.type === 'DROP_POD') bannerEl.textContent = `P${ev.playerId + 1} DROP-POD CATCH-UP`;
      }
      audio.handle(world.events);
      acc -= FIXED_MS;
      steps++;
    }
    if (steps === 5) acc = 0; // spiral-of-death guard
    const alpha = Math.min(1, acc / FIXED_MS);
    renderer.draw(world, alpha);
    hud();
    if ((world.gameOver || world.stageComplete) && !endShown) {
      endShown = true;
      endTitle.textContent = world.stageComplete ? 'STAGE CLEAR' : 'GAME OVER';
      endText.textContent = world.stageComplete
        ? `The Leviathan is down. Score ${world.score}. Press R or Play Again — Boss Rush is on the title screen.`
        : `Score ${world.score}. Standard mode respawns at checkpoints in under half a second; the run ends when both soldiers fall.`;
      endEl.classList.remove('hidden');
    }
    if (!world.gameOver && !world.stageComplete) endShown = false;
  } else {
    renderer.draw(world, 1);
  }
}

async function boot(): Promise<void> {
  const host = document.getElementById('game');
  if (host) await renderer.init(host);
  window.__GAME_DEBUG__ = {
    world: () => world,
    stepTicks: (n: number) => { for (let i = 0; i < n; i++) step(world, []); },
  };
  requestAnimationFrame(frame);
}

void boot();
