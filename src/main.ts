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
import { loadSprites } from './render/assets';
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
  const startCount = Math.min(4, 1 + input.joinRequests.size) as WorldState['playerCount'];
  world = createWorld({ mode, playerCount: startCount });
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
  hudEl.classList.toggle('many', world.players.length >= 3); // compact 2-col grid in 3-4P
  // 16-bit neo-arcade panels (ui_stage_target): pixel-bordered P1 cyan /
  // P2 amber boxes, segmented hearts (single diamond in Classic), and
  // primary/reserve weapon slots with the active one highlighted.
  const parts = world.players.map((p) => {
    const hearts = world.mode === 'classic'
      ? `<span class="diamond${p.alive ? '' : ' off'}">◆</span>`
      : Array.from({ length: 3 }, (_, i) => `<span class="heart${i < p.hp ? '' : ' off'}">♥</span>`).join('');
    const slots = p.weapons.map((w, i) =>
      `<span class="slot${i === p.activeSlot ? ' active' : ''}">${w ? w.toUpperCase() : '——'}</span>`).join('');
    const state = p.locomotion.kind === 'downed' ? '<span class="down">DOWN — REVIVE!</span>' : p.alive ? '' : '<span class="down">OUT</span>';
    return `<div class="panel p${p.id + 1}"><span class="pname">P${p.id + 1}</span><span class="hearts">${hearts}</span><span class="slots">${slots}</span>${state}</div>`;
  });
  const status = world.stageComplete ? 'CLEAR!' : world.gameOver ? 'GAME OVER' : `CAM ${Math.round(world.camera.x)}`;
  hudEl.innerHTML = `${parts.join('')}<div class="panel score"><span>SCORE <b>${world.score}</b></span><span>${status}</span></div>`;
}

/** Live-join helper shared by P2/P3/P4: spawn on the lead standing
 * player with spawn protection, rescale a living boss by the
 * bossHpScaleByPlayers ratio for the new count, and pair up any weapon
 * pickups still waiting ahead of the camera. */
function addPlayer(id: number): void {
  const lead = world.players.find((p) => p.alive && p.locomotion.kind !== 'downed') ?? world.players[0]!;
  const np = createPlayer(id, lead.pos.x, lead.pos.y);
  np.invulnTicks = msToTicks(1500);
  const oldCount = world.playerCount;
  world.players.push(np);
  world.playerCount = (oldCount + 1) as WorldState['playerCount'];
  const ratio = (TUNING.bossHpScaleByPlayers[world.playerCount - 1] ?? 1) / (TUNING.bossHpScaleByPlayers[oldCount - 1] ?? 1);
  for (const e of world.enemies) {
    if (e.kind === 'boss' && e.alive) {
      e.hp = Math.round(e.hp * ratio);
      e.maxHp = Math.round(e.maxHp * ratio);
    }
  }
  for (const pk of [...world.pickups]) {
    if (pk.active && pk.paired && pk.pos.x > world.camera.x + world.camera.w) {
      world.pickups.push({ id: pk.id + 500 + id * 1000, pos: { x: pk.pos.x + 44, y: pk.pos.y }, weapon: pk.weapon, active: true, paired: true });
    }
  }
  bannerEl.textContent = `P${id + 1} JOINED`;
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
      const sampleCount = Math.min(4, Math.max(world.playerCount, 1 + input.joinRequests.size)) as WorldState['playerCount'];
      const inputs = input.sample(bindings, sampleCount);
      // Live joins (P2: Enter / pad 1, P3: F3 / pad 2, P4: F4 / pad 3):
      // honor the next sequential slot via the shared addPlayer helper.
      while (world.playerCount < 4 && input.joinRequests.has(world.playerCount)) {
        addPlayer(world.playerCount);
      }
      step(world, inputs);
      // Consume the per-tick event queue: audio + particles + banner.
      renderer.handleEvents(world.events);
      renderer.stepFx(world); // VFX timers run on the 60 Hz tick, not rAF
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
  const spritePromise = loadSprites(); // parallel with renderer init
  if (host) await renderer.init(host);
  renderer.attachSprites(await spritePromise);
  window.__GAME_DEBUG__ = {
    world: () => world,
    stepTicks: (n: number) => { for (let i = 0; i < n; i++) step(world, []); },
  };
  hud(); // paint the panels once so the page is complete behind the title
  requestAnimationFrame(frame);
}

void boot();
