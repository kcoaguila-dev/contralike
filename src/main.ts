// Entry point: fixed-timestep loop, 1-4P co-op live join, 6-stage progression,
// 6-Boss Rush, 16-bit BGM switching, Pause / Audio / Key Remap UI, and Medals.
import { FIXED_DT, MAX_FRAME_SPIKE_MS, msToTicks } from './sim/constants';
import { createWorld, resetBossesOnRespawn, step } from './sim/sim';
import { createPlayer } from './sim/player';
import { STAGES, getStage } from './data/stages';
import { DEMO_MAX_STAGE, isDemoMode, isStageUnlocked } from './config/demo';

const DEMO = isDemoMode();
import { TUNING } from './data/tuning';
import type { DifficultyMode, PlayerCount, WorldState } from './sim/types';
import { DEFAULT_PAD_BINDINGS, InputManager, P1_BINDINGS, P2_BINDINGS, PAD_PRESETS, detectPadFamily, isSecondaryR2FireAvailable, loadBindings, loadPadBindings, padButton, padButtonLabel, remapPadBinding, saveBindings, savePadBindings, savePadDeadzone, type Bindings, type PadBindings, type PadFamily } from './input/input';
import { Renderer } from './render/renderer';
import { loadSprites } from './render/assets';
import { SynthAudio } from './audio/synth';
import { BgmPlayer } from './audio/bgm';
import { formatTime, loadMedals, recordStageClear } from './ui/storage';

const FIXED_MS = FIXED_DT * 1000;

let selectedStageId = 1;
let world: WorldState = createWorld({ stageId: 1, mode: 'standard', playerCount: 1 });
let running = false;
let paused = false;
let bossRush = false;

// Run stats for Stage Clear Scorecard (tracked outside sim).
let runDeaths = 0;
let runDeflects = 0;
let runKills = 0;

const renderer = new Renderer();
const audio = new SynthAudio();
const bgm = new BgmPlayer(audio);
const input = new InputManager();
let bindings = loadBindings();
let padBindings: PadBindings = loadPadBindings();
input.padBindings = padBindings;

const hudEl = document.getElementById('hudPanels') as HTMLElement;
const stageSelectEl = document.getElementById('stageSelect') as HTMLElement;
const bannerEl = document.getElementById('banner') as HTMLElement;
let wasBossOnCam = false;
let prevTurrets = 0;
/** Arcade title-bar banner: sets the text and restarts the slide-in
 *  animation; the bar fades itself out after holdMs (CSS keyframes). */
function showBanner(text: string, holdMs = 1700): void {
  bannerEl.textContent = text;
  bannerEl.classList.remove('show');
  void bannerEl.offsetWidth; // reflow: restart the animation
  bannerEl.style.animationDuration = `${holdMs}ms`;
  bannerEl.classList.add('show');
}
const titleEl = document.getElementById('title') as HTMLElement;
const pauseEl = document.getElementById('pause') as HTMLElement;
const endEl = document.getElementById('endcard') as HTMLElement;
const endTitle = document.getElementById('endTitle') as HTMLElement;
const endText = document.getElementById('endText') as HTMLElement;
const badge1cc = document.getElementById('badge1cc') as HTMLElement;
const statsGrid = document.getElementById('statsGrid') as HTMLElement;
const nextStageBtn = document.getElementById('nextStageBtn') as HTMLButtonElement;
const modeLabel = document.getElementById('modeLabel') as HTMLElement;
const stageGrid = document.getElementById('stageGrid') as HTMLElement;
const stageSubtitle = document.getElementById('stageSubtitle') as HTMLElement;
const coopStatus = document.getElementById('coopStatus') as HTMLElement;
const muteTopBtn = document.getElementById('muteTopBtn') as HTMLButtonElement;
const bindGrid = document.getElementById('bindGrid') as HTMLElement;
const volMaster = document.getElementById('volMaster') as HTMLInputElement;
const volBgm = document.getElementById('volBgm') as HTMLInputElement;
const volSfx = document.getElementById('volSfx') as HTMLInputElement;

declare global {
  interface Window { __GAME_DEBUG__?: { world: () => WorldState; stepTicks: (n: number) => void } }
}

const STAGE_ACCENTS: Record<number, string> = {
  1: '#ff4d2e', 2: '#ff8a3c', 3: '#7dd3fc', 4: '#f59e0b', 5: '#a78bfa', 6: '#ffd23e',
};

function renderStageSelector(): void {
  const medals = loadMedals();
  stageGrid.innerHTML = '';
  for (const st of STAGES) {
    const rec = medals[st.id];
    const btn = document.createElement('button');
    const locked = !isStageUnlocked(st.id, DEMO);
    btn.className = `stage-btn${st.id === selectedStageId ? ' selected' : ''}${locked ? ' locked' : ''}`;
    btn.style.setProperty('border-left', `10px solid ${STAGE_ACCENTS[st.id] ?? '#334155'}`, 'important');
    if (locked) {
      btn.disabled = true;
      btn.innerHTML = `S${st.id}: ${st.name}<span class="s-meta">VS ${st.bossName}</span><span class="s-meta"><span class="medal">LOCKED · FULL GAME</span></span>`;
      stageGrid.appendChild(btn);
      continue;
    }
    const medalText = rec?.noDeath ? '★ 1CC' : rec?.cleared ? '✓ CLEAR' : 'UNPLAYED';
    const timeText = rec?.cleared ? ` · ${formatTime(rec.bestTimeMs)}` : '';
    btn.innerHTML = `S${st.id}: ${st.name}<span class="s-meta">VS ${st.bossName}</span><span class="s-meta"><span class="medal">${medalText}</span>${timeText}</span>`;
    btn.addEventListener('click', () => {
      selectedStageId = st.id;
      stageSubtitle.textContent = `Stage ${st.id} — ${st.subtitle}`;
      renderStageSelector();
      if (!stageSelectEl.classList.contains('hidden')) hideStageSelect();
    });
    stageGrid.appendChild(btn);
  }
}

function showStageSelect(): void {
  titleEl.classList.add('hidden');
  endEl.classList.add('hidden');
  renderStageSelector();
  stageSelectEl.classList.remove('hidden');
}

function hideStageSelect(): void {
  stageSelectEl.classList.add('hidden');
  titleEl.classList.remove('hidden');
}

const volValEls = {
  master: document.getElementById('volMasterVal'),
  bgm: document.getElementById('volBgmVal'),
  sfx: document.getElementById('volSfxVal'),
};
function syncAudioReadouts(): void {
  if (volValEls.master) volValEls.master.textContent = `${volMaster.value}%`;
  if (volValEls.bgm) volValEls.bgm.textContent = `${volBgm.value}%`;
  if (volValEls.sfx) volValEls.sfx.textContent = `${volSfx.value}%`;
}
function syncAudioUi(): void {
  const s = audio.getSettings();
  volMaster.value = String(Math.round(s.masterVol * 100));
  volBgm.value = String(Math.round(s.bgmVol * 100));
  volSfx.value = String(Math.round(s.sfxVol * 100));
  muteTopBtn.textContent = s.muted ? 'SOUND OFF' : 'SOUND ON';
  syncAudioReadouts();
}

const BIND_LABELS: [keyof Bindings, string][] = [
  ['left', 'LEFT'], ['right', 'RIGHT'], ['up', 'UP'], ['down', 'DOWN'],
  ['jump', 'JUMP'], ['fire', 'FIRE'], ['dash', 'DASH'], ['deflect', 'PARRY'],
  ['aimLock', 'AIM LOCK'], ['swap', 'SWAP'],
];

let activeBindTab: 'p1' | 'p2' = 'p1';
const tabP1 = document.getElementById('tabP1') as HTMLButtonElement | null;
const tabP2 = document.getElementById('tabP2') as HTMLButtonElement | null;
tabP1?.addEventListener('click', () => { activeBindTab = 'p1'; input.cancelCapture(); renderBindGrid(); });
tabP2?.addEventListener('click', () => { activeBindTab = 'p2'; input.cancelCapture(); renderBindGrid(); });

function renderBindGrid(): void {
  tabP1?.classList.toggle('active', activeBindTab === 'p1');
  tabP2?.classList.toggle('active', activeBindTab === 'p2');
  const target = bindings[activeBindTab];
  bindGrid.innerHTML = '';
  for (const [key, label] of BIND_LABELS) {
    const btn = document.createElement('button');
    btn.className = 'bind-btn';
    btn.innerHTML = `<span>${label}</span><b>${target[key]}</b>`;
    btn.addEventListener('click', () => {
      btn.classList.add('listening');
      btn.innerHTML = `<span>${label}</span><b>PRESS KEY…</b>`;
      input.captureNextKey((code) => {
        bindings[activeBindTab][key] = code;
        saveBindings(bindings);
        renderBindGrid();
      });
    });
    bindGrid.appendChild(btn);
  }
}

const PAD_BIND_LABELS: [keyof PadBindings, string][] = [
  ['jump', 'JUMP'], ['fire', 'FIRE'], ['dash', 'DASH'],
  ['deflect', 'DEFLECT'], ['aimLock', 'AIM LOCK'], ['swap', 'SWAP WEAPON'],
];
let activePadFamily: PadFamily = 'playstation';
const padFamilyBadge = document.getElementById('padFamilyBadge') as HTMLElement | null;
const padDeadzoneEl = document.getElementById('padDeadzone') as HTMLInputElement | null;
const deadzoneLabelEl = document.getElementById('deadzoneLabel') as HTMLElement | null;

function syncDeadzoneUi(): void {
  const pct = Math.round(input.deadzone * 100);
  if (padDeadzoneEl) padDeadzoneEl.value = String(pct);
  if (deadzoneLabelEl) deadzoneLabelEl.textContent = `Stick Deadzone: ${pct}%`;
}
padDeadzoneEl?.addEventListener('input', () => {
  input.deadzone = Number(padDeadzoneEl.value) / 100;
  savePadDeadzone(input.deadzone);
  syncDeadzoneUi();
});

function refreshPadDiagram(): void {
  const fam = activePadFamily;
  if (padFamilyBadge) padFamilyBadge.textContent = fam.toUpperCase();
  for (let i = 0; i <= 3; i++) {
    const sym = document.getElementById(`dg-s${i}`);
    if (sym) sym.textContent = padButtonLabel(i, fam);
  }
  const t4 = document.getElementById('dg-t4');
  const t5 = document.getElementById('dg-t5');
  const pauseLbl = document.getElementById('dg-pause');
  if (t4) t4.textContent = padButtonLabel(4, fam);
  if (t5) t5.textContent = padButtonLabel(5, fam);
  if (pauseLbl) pauseLbl.textContent = `PAUSE = ${padButtonLabel(9, fam)}`;

  const byIndex = new Map<number, string>();
  for (const [key, label] of PAD_BIND_LABELS) byIndex.set(padBindings[key], label);
  if (isSecondaryR2FireAvailable(padBindings)) byIndex.set(7, 'FIRE ALT');
  for (let i = 0; i <= 7; i++) {
    const el = document.getElementById(`dg-l${i}`);
    if (el) el.textContent = byIndex.get(i) ?? padButtonLabel(i, fam);
  }
}

let padCaptureActive = false;
const padBindGrid = document.getElementById('padBindGrid') as HTMLElement | null;

function applyPadBindings(next: PadBindings): void {
  padBindings = { ...next };
  input.padBindings = padBindings;
  savePadBindings(padBindings);
  renderPadBindGrid();
}

function renderPadBindGrid(): void {
  refreshPadDiagram();
  syncDeadzoneUi();
  if (!padBindGrid) return;
  padBindGrid.innerHTML = '';
  for (const [key, label] of PAD_BIND_LABELS) {
    const btn = document.createElement('button');
    btn.className = 'bind-btn';
    const idx = padBindings[key];
    btn.innerHTML = `<span>${label}</span><b>${padButtonLabel(idx, activePadFamily)} (${idx})</b>`;
    btn.addEventListener('click', () => {
      btn.classList.add('listening');
      btn.innerHTML = `<span>${label}</span><b>PRESS PAD BUTTON…</b>`;
      padCaptureActive = true;
      input.captureNextPadButton((pressed) => {
        padCaptureActive = false;
        applyPadBindings(remapPadBinding(padBindings, key, pressed));
      });
    });
    padBindGrid.appendChild(btn);
  }
}
document.getElementById('presetClassicBtn')?.addEventListener('click', () => applyPadBindings(PAD_PRESETS.classic));
document.getElementById('presetModernBtn')?.addEventListener('click', () => applyPadBindings(PAD_PRESETS.modern));
document.getElementById('resetPadBindsBtn')?.addEventListener('click', () => applyPadBindings(DEFAULT_PAD_BINDINGS));
const rumbleBtn = document.getElementById('rumbleBtn');
function syncRumbleBtn(): void { if (rumbleBtn) rumbleBtn.textContent = `RUMBLE: ${input.rumbleOn ? 'ON' : 'OFF'}`; }
rumbleBtn?.addEventListener('click', () => { input.setRumbleEnabled(!input.rumbleOn); syncRumbleBtn(); if (input.rumbleOn) input.rumbleAll(0.4, 0.4, 120); });
syncRumbleBtn();

// ---- Gamepad menu navigation (TV: no mouse, so the pad must be able
// to drive the title / pause / end menus). D-pad or stick moves a
// visible focus ring, Cross activates, Options quick-starts. ----
const menuNav = { els: [] as HTMLElement[], idx: 0, prev: new Map<string, boolean>(), nextRepeatAt: 0, root: null as HTMLElement | null };

function currentOverlay(): HTMLElement | null {
  if (!pauseEl.classList.contains('hidden')) return pauseEl;
  if (!stageSelectEl.classList.contains('hidden')) return stageSelectEl;
  if (!titleEl.classList.contains('hidden')) return titleEl;
  if (!endEl.classList.contains('hidden')) return endEl;
  return null;
}

function pollMenuNav(now: number): void {
  const root = currentOverlay();
  if (!root || padCaptureActive) {
    if (menuNav.els.length) menuNav.els.forEach((e) => e.classList.remove('pad-focus'));
    menuNav.els = []; menuNav.root = null;
    return;
  }
  if (root !== menuNav.root) { menuNav.root = root; menuNav.idx = 0; }
  const els = [...root.querySelectorAll('button, input[type="range"]')].filter((b) => !b.classList.contains('hidden') && b.closest('.hidden') === null && !(b as HTMLButtonElement).disabled) as HTMLElement[];
  menuNav.els = els;
  if (els.length === 0) return;
  menuNav.idx = Math.max(0, Math.min(menuNav.idx, els.length - 1));
  els.forEach((e, i) => e.classList.toggle('pad-focus', i === menuNav.idx));
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) as Gamepad[] : [];
  const pad = pads.find((p) => InputManager.isRealGamepad(p));
  if (!pad) return;
  const detected = detectPadFamily(pad.id);
  if (detected !== activePadFamily) {
    activePadFamily = detected;
    if (root === pauseEl) renderPadBindGrid();
  }
  const edge = (i: number): boolean => {
    const k = `m${i}`;
    const cur = padButton(pad, i);
    const was = menuNav.prev.get(k) ?? false;
    menuNav.prev.set(k, cur);
    return cur && !was;
  };
  const ax = pad.axes[0] ?? 0; const ay = pad.axes[1] ?? 0;
  let mx = 0; let my = 0;
  if (padButton(pad, 14) || ax < -0.6) mx = -1; else if (padButton(pad, 15) || ax > 0.6) mx = 1;
  if (padButton(pad, 12) || ay < -0.6) my = -1; else if (padButton(pad, 13) || ay > 0.6) my = 1;
  // Unmapped stacks (raw Sony over Bluetooth) report the D-pad as a
  // hat on axes[9], not as buttons — menus must read it too, exactly
  // like gameplay does (Kazuo's TV: pad moved in-game but not in menus).
  if (pad.mapping !== 'standard' && pad.axes.length > 9) {
    const hs = Math.round((pad.axes[9] ?? 0) * 7);
    if (hs === 3 || hs === 5 || hs === 7) mx = -1;
    if (hs === -1 || hs === -3 || hs === -5) mx = 1;
    if (hs === -7 || hs === -5 || hs === 7) my = -1;
    if (hs === -1 || hs === 1 || hs === 3) my = 1;
  }
  const focused = els[menuNav.idx];
  if ((mx !== 0 || my !== 0) && now >= menuNav.nextRepeatAt) {
    menuNav.nextRepeatAt = now + 170;
    if (focused instanceof HTMLInputElement && focused.type === 'range' && mx !== 0) {
      const stepVal = Number(focused.step) || 5;
      const minVal = Number(focused.min) || 0;
      const maxVal = Number(focused.max) || 100;
      focused.value = String(Math.max(minVal, Math.min(maxVal, Number(focused.value) + mx * stepVal)));
      focused.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      const inGrid = focused?.classList.contains('stage-btn');
      if (mx !== 0) menuNav.idx += mx;
      if (my !== 0) menuNav.idx += inGrid ? my * 3 : my;
      menuNav.idx = ((menuNav.idx % els.length) + els.length) % els.length;
      els[menuNav.idx]?.scrollIntoView({ block: 'nearest' });
    }
  }
  if (edge(0) && focused && !(focused instanceof HTMLInputElement)) focused.click();
  if (edge(1) && root === pauseEl) setPaused(false);
  if (edge(1) && root === stageSelectEl) hideStageSelect();
  // L1 / R1 flip the pause tabs (never while a remap capture is listening).
  if (root === pauseEl) {
    if (edge(5)) cyclePauseTab(1);
    if (edge(4)) cyclePauseTab(-1);
  }
  if (edge(9) && root === titleEl) document.getElementById('startBtn')?.click();
}

type PauseTab = 'gamepad' | 'keyboard' | 'audio';
const PAUSE_TABS: PauseTab[] = ['gamepad', 'keyboard', 'audio'];
let pauseTab: PauseTab = 'keyboard';
const pausePanels: Record<PauseTab, HTMLElement | null> = {
  gamepad: document.getElementById('ppGamepad'),
  keyboard: document.getElementById('ppKeyboard'),
  audio: document.getElementById('ppAudio'),
};
const pauseTabBtns: Record<PauseTab, HTMLElement | null> = {
  gamepad: document.getElementById('ptabGamepad'),
  keyboard: document.getElementById('ptabKeyboard'),
  audio: document.getElementById('ptabAudio'),
};
function showPauseTab(tab: PauseTab): void {
  pauseTab = tab;
  for (const t of PAUSE_TABS) {
    pausePanels[t]?.classList.toggle('hidden', t !== tab);
    pauseTabBtns[t]?.classList.toggle('active', t === tab);
  }
}
function cyclePauseTab(dir: 1 | -1): void {
  const i = PAUSE_TABS.indexOf(pauseTab);
  showPauseTab(PAUSE_TABS[(i + dir + PAUSE_TABS.length) % PAUSE_TABS.length]!);
  menuNav.idx = 0; // focus restarts at the new tab's first visible control
}
for (const t of PAUSE_TABS) pauseTabBtns[t]?.addEventListener('click', () => showPauseTab(t));

function setPaused(next: boolean): void {
  paused = next;
  bgm.setDucked(next);
  if (next) {
    syncAudioUi();
    renderBindGrid();
    renderPadBindGrid();
    // Default tab: GAMEPAD when a real pad is connected, else KEYBOARD.
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) as Gamepad[] : [];
    showPauseTab(pads.some((p) => InputManager.isRealGamepad(p)) ? 'gamepad' : 'keyboard');
    pauseEl.classList.remove('hidden');
  } else {
    input.cancelCapture();
    input.cancelPadCapture();
    padCaptureActive = false;
    pauseEl.classList.add('hidden');
  }
}

function start(stageId: number, mode: DifficultyMode, rush: boolean): void {
  if (!isStageUnlocked(stageId, DEMO)) return; // demo builds can never start a locked stage
  selectedStageId = stageId;
  bossRush = rush;
  runDeaths = 0; runDeflects = 0; runKills = 0;
  const stage = getStage(stageId);
  const count = input.desiredPlayerCount;
  world = createWorld({ stageId, mode, playerCount: count });
  if (rush) {
    const bossCp = stage.checkpoints[stage.checkpoints.length - 1] ?? stage.length - 1080;
    world.checkpointX = bossCp;
    world.checkpointIndex = stage.checkpoints.length - 1;
    for (const p of world.players) { p.pos.x = bossCp + 80 + p.id * 28; p.prevPos.x = p.pos.x; }
    world.camera.x = bossCp;
    world.enemies = world.enemies.filter((e) => e.kind === 'boss');
  }
  const modeText = mode === 'classic' ? 'CLASSIC 1-HIT' : 'STANDARD · 3 HP';
  modeLabel.textContent = rush
    ? `BOSS RUSH ${stageId}/6 · ${stage.bossName}`
    : `STAGE ${stageId}: ${stage.name} · ${modeText}`;
  titleEl.classList.add('hidden');
  stageSelectEl.classList.add('hidden');
  endEl.classList.add('hidden');
  pauseEl.classList.add('hidden');
  wasBossOnCam = false;
  prevTurrets = 2;
  showBanner(rush ? `BOSS RUSH — ${stage.bossName}` : `STAGE ${stageId} — ${stage.name}`, 2300);
  paused = false;
  running = true;
  bgm.setDucked(false);
  bgm.setTrack(rush ? 'boss' : 'stage', stageId);
}

function respawnAtCheckpoint(): void {
  resetBossesOnRespawn(world); // Restart Checkpoint restarts the boss fight cleanly too
  const stage = getStage(world.stageId);
  for (const p of world.players) {
    p.alive = true;
    p.hp = world.mode === 'classic' ? 1 : TUNING.playerMaxHpStandard;
    p.pos.x = world.checkpointX + p.id * 24;
    p.pos.y = stage.groundY - 48;
    p.prevPos.x = p.pos.x; p.prevPos.y = p.pos.y;
    p.vel.x = 0; p.vel.y = 0;
    p.locomotion = { kind: 'idle' };
    p.invulnTicks = msToTicks(1500);
  }
  world.camera.x = Math.max(0, world.checkpointX - 60);
  setPaused(false);
}

function addLatePlayers(desired: PlayerCount): void {
  if (desired <= world.playerCount) return;
  const lead = world.players.find((p) => p.alive) ?? world.players[0]!;
  const prevScale = TUNING.bossHpScaleByPlayers[world.playerCount - 1] ?? 1;
  const nextScale = TUNING.bossHpScaleByPlayers[desired - 1] ?? 1;
  for (let id = world.playerCount; id < desired; id++) {
    const np = createPlayer(id, lead.pos.x, lead.pos.y);
    np.invulnTicks = msToTicks(1500);
    world.players.push(np);
    showBanner(`P${id + 1} JOINED`, 1300);
  }
  world.playerCount = desired;
  const ratio = nextScale / prevScale;
  for (const e of world.enemies) {
    if (e.kind === 'boss' && e.alive) {
      e.hp = Math.round(e.hp * ratio);
      e.maxHp = Math.round(e.maxHp * ratio);
    }
  }
}

document.getElementById('startBtn')?.addEventListener('click', () => start(selectedStageId, 'standard', false));
document.getElementById('classicBtn')?.addEventListener('click', () => start(selectedStageId, 'classic', false));
document.getElementById('bossRushBtn')?.addEventListener('click', () => start(1, 'standard', true));
if (DEMO) {
  document.getElementById('demoBadge')?.classList.remove('hidden');
  const rushBtn = document.getElementById('bossRushBtn');
  if (rushBtn) rushBtn.textContent = '2-BOSS DEMO RUSH';
}
document.getElementById('settingsBtn')?.addEventListener('click', () => setPaused(true));
document.getElementById('stageSelectBtn')?.addEventListener('click', () => showStageSelect());
document.getElementById('stagesBackBtn')?.addEventListener('click', () => hideStageSelect());

// Fullscreen toggle (title menu + HUD strip). Hidden where unsupported.
const fsBtn = document.getElementById('fsBtn') as HTMLButtonElement | null;
const fsTopBtn = document.getElementById('fsTopBtn') as HTMLButtonElement | null;
function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  else void document.documentElement.requestFullscreen().catch(() => {});
}
if (typeof document.documentElement.requestFullscreen !== 'function') {
  fsBtn?.classList.add('hidden');
  fsTopBtn?.classList.add('hidden');
}
fsBtn?.addEventListener('click', toggleFullscreen);
fsTopBtn?.addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', () => {
  if (fsBtn) fsBtn.textContent = document.fullscreenElement ? 'EXIT FULLSCREEN' : 'FULLSCREEN';
  fitStage();
});
document.getElementById('pauseTopBtn')?.addEventListener('click', () => setPaused(!paused));
document.getElementById('resumeBtn')?.addEventListener('click', () => setPaused(false));
document.getElementById('restartCpBtn')?.addEventListener('click', () => { if (running) respawnAtCheckpoint(); });
document.getElementById('restartStageBtn')?.addEventListener('click', () => start(world.stageId, world.mode, bossRush));
function backToStageSelect(): void {
  running = false;
  setPaused(false);
  world = createWorld({ stageId: 1, mode: 'standard', playerCount: 1 }); // fresh attract backdrop
  endShown = false;
  showStageSelect();
  bgm.setTrack('title');
}
document.getElementById('toTitleBtn')?.addEventListener('click', backToStageSelect);
document.getElementById('endTitleBtn')?.addEventListener('click', backToStageSelect);
document.getElementById('againBtn')?.addEventListener('click', () => start(world.stageId, world.mode, bossRush));
nextStageBtn.addEventListener('click', () => start(Math.min(STAGES.length, world.stageId + 1), world.mode, bossRush));

const toggleMute = () => {
  const cur = audio.getSettings();
  audio.setSettings({ muted: !cur.muted });
  syncAudioUi();
};
muteTopBtn.addEventListener('click', toggleMute);
document.getElementById('muteBtn')?.addEventListener('click', toggleMute);
volMaster.addEventListener('input', () => { audio.setSettings({ masterVol: Number(volMaster.value) / 100 }); syncAudioReadouts(); });
volBgm.addEventListener('input', () => { audio.setSettings({ bgmVol: Number(volBgm.value) / 100 }); syncAudioReadouts(); });
volSfx.addEventListener('input', () => { audio.setSettings({ sfxVol: Number(volSfx.value) / 100 }); syncAudioReadouts(); });
document.getElementById('resetBindsBtn')?.addEventListener('click', () => {
  bindings = { p1: { ...P1_BINDINGS }, p2: { ...P2_BINDINGS } };
  saveBindings(bindings);
  renderBindGrid();
});

window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && !stageSelectEl.classList.contains('hidden')) { hideStageSelect(); return; }
  if (e.code === 'Escape' && running && !world.gameOver && !world.stageComplete) setPaused(!paused);
  if (e.code === 'KeyR' && (world.gameOver || world.stageComplete)) start(world.stageId, world.mode, bossRush);
});

function hud(): void {
  const parts = world.players.map((p) => {
    const hearts = world.mode === 'classic'
      ? `<span class="diamond${p.alive ? '' : ' off'}">◆</span>`
      : Array.from({ length: 3 }, (_, i) => `<span class="heart${i < p.hp ? '' : ' off'}">♥</span>`).join('');
    const slots = p.weapons.map((w, i) =>
      `<span class="slot${i === p.activeSlot ? ' active' : ''}">${w ? w.toUpperCase() : '——'}</span>`).join('');
    const state = p.locomotion.kind === 'downed' ? '<span class="down">DOWN!</span>' : p.alive ? '' : '<span class="down">OUT</span>';
    return `<div class="panel p${p.id + 1}"><span class="pname">P${p.id + 1}</span><span class="hearts">${hearts}</span><span class="slots">${slots}</span>${state}</div>`;
  });
  const status = world.stageComplete ? 'CLEAR!' : world.gameOver ? 'GAME OVER' : `S${world.stageId} · ${formatTime(world.timeMs)}`;
  const hint = (!world.stageComplete && !world.gameOver) ? input.joinHint(world.playerCount) : null;
  const hintHtml = hint ? `<div class="panel join-hint">P${hint.slot + 1} PRESS ${hint.label} TO JOIN</div>` : '';
  hudEl.innerHTML = `${parts.join('')}<div class="panel score"><span>SCORE <b>${world.score}</b></span><span>${status}</span></div>${hintHtml}`;
}

let last = performance.now();
let acc = 0;
let endShown = false;

const padDebugEl = document.getElementById('padDebug') as HTMLElement | null;

function updatePadDebug(): void {
  if (!padDebugEl || pauseEl.classList.contains('hidden')) return;
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) as Gamepad[] : [];
  if (pads.length === 0) {
    padDebugEl.textContent = 'NO GAMEPAD — PRESS ANY PAD BUTTON';
    return;
  }
  const real = pads.find((p) => !/remote/i.test(p.id) && p.axes.length >= 4 && p.buttons.length >= 10);
  document.querySelectorAll('[data-dg]').forEach((el) => {
    const idx = Number(el.getAttribute('data-dg'));
    el.classList.toggle('on', !!real && padButton(real, idx));
  });
  const dpad = document.getElementById('dg-dpad');
  if (dpad) {
    const on = !!real && [12, 13, 14, 15].some((i) => padButton(real, i));
    dpad.querySelectorAll('.dg-btn').forEach((r) => r.classList.toggle('on', on));
  }
  const stick = document.getElementById('dg-stick');
  if (stick && real) stick.classList.toggle('on', Math.abs(real.axes[0] ?? 0) > 0.4 || Math.abs(real.axes[1] ?? 0) > 0.4);
  if (!real) {
    padDebugEl.textContent = 'PAD IGNORED — NOT A GAME CONTROLLER';
    return;
  }
  const pressed: number[] = [];
  real.buttons.forEach((b, i) => { if (b.pressed || b.value > 0.4) pressed.push(i); });
  padDebugEl.textContent = `PAD ${real.index + 1} · ${detectPadFamily(real.id).toUpperCase()} · BTNS ${pressed.length ? pressed.join(',') : '—'} · STICK ${(real.axes[0] ?? 0).toFixed(1)},${(real.axes[1] ?? 0).toFixed(1)}`;
}

// Cabinet fit: #stage is a fixed 960x540 screen scaled to the viewport
// — UP on big displays (2x on a 1080p TV/PC), down on small ones, with
// black letterbox from the viewport itself. TV browsers keep a 96%
// title-safe margin against overscan; desktop fills edge to edge.
function isTvBrowser(): boolean {
  return /SmartTV|Android TV|AFT|BRAVIA|HbbTV|Tizen|Web0S/i.test(navigator.userAgent);
}
function fitStage(): void {
  const stage = document.getElementById('stage');
  if (!stage) return;
  const margin = isTvBrowser() ? 0.96 : 1;
  const s = Math.min(window.innerWidth / 960, window.innerHeight / 540) * margin;
  stage.style.transform = `scale(${s})`;
}
window.addEventListener('resize', fitStage);
fitStage();

function frame(now: number): void {
  requestAnimationFrame(frame);
  updatePadDebug();
  pollMenuNav(now);
  if (paused) input.servicePadCapture();
  let elapsed = now - last;
  last = now;
  if (elapsed > MAX_FRAME_SPIKE_MS) elapsed = MAX_FRAME_SPIKE_MS;

  if (running && !paused && !world.gameOver && !world.stageComplete) {
    const dcSlot = input.consumeDisconnectedSlot();
    if (dcSlot !== null) {
      showBanner(`P${dcSlot + 1} CONTROLLER DISCONNECTED — PAUSED`, 2600);
      setPaused(true);
    }
  }
  if (running && input.pollGamepadPause() && !world.gameOver && !world.stageComplete) setPaused(!paused);

  if (!running) {
    const c = input.desiredPlayerCount;
    coopStatus.textContent = `${c} PLAYER${c > 1 ? 'S' : ''} READY`;
    // Attract mode: slow ping-pong pan across the Stage 1 dockyard
    // (parallax + rain keep moving because draw() reads world.tick).
    document.body.classList.add('menu-mode');
    const maxPan = Math.max(0, getStage(1).length - world.camera.w);
    const phase = (now / 16.7) % 7200;
    const tri = phase < 3600 ? phase / 3600 : 2 - phase / 3600;
    world.camera.x = Math.round(tri * maxPan * 0.66);
    world.tick++;
    renderer.draw(world, 1);
    return;
  }
  document.body.classList.remove('menu-mode');

  if (paused) {
    acc = 0;
    renderer.draw(world, 1);
    return;
  }

  acc += elapsed;
  let steps = 0;
  while (acc >= FIXED_MS && steps < 5) {
    const desired = input.desiredPlayerCount;
    if (desired > world.playerCount) addLatePlayers(desired);
    const inputs = input.sample(bindings, world.playerCount);
    step(world, inputs);
    renderer.handleEvents(world.events, world.stageId);
    renderer.stepFx(world);
    for (const ev of world.events) {
      if (ev.type === 'HIT_CONFIRMED' && ev.killed) { runKills++; renderer.burst(ev.x, ev.y, 0xff4d2e, 8); }
      if (ev.type === 'PARRY_DEFLECT') { runDeflects++; renderer.burst(ev.x, ev.y, 0x67e8f9, 6); }
      if (ev.type === 'PLAYER_HIT' && ev.hpLeft === 0) runDeaths++;
      if (ev.type === 'CHECKPOINT') showBanner('CHECKPOINT', 1300);
      if (ev.type === 'BOSS_PHASE_CHANGE') showBanner(`BOSS — PHASE ${ev.phase}`, 1800);
      if (ev.type === 'PLAYER_HIT') input.rumble(ev.playerId, 0.85, 0.45, 180);
      if (ev.type === 'PARRY_DEFLECT') input.rumble(ev.playerId, 0.25, 0.8, 90);
      if (ev.type === 'BOSS_PHASE_CHANGE') input.rumbleAll(0.6, 0.6, 320);
      if (ev.type === 'ENEMY_DOWN' && ev.kind === 'miniboss') input.rumbleAll(0.5, 0.3, 240);
      if (ev.type === 'STAGE_COMPLETE') input.rumbleAll(0.7, 0.5, 400);
      if (ev.type === 'PLAYER_DOWNED') showBanner(`P${ev.playerId + 1} DOWN — REVIVE!`, 2000);
      if (ev.type === 'PLAYER_REVIVED') showBanner(`P${ev.playerId + 1} REVIVED`, 1300);
      if (ev.type === 'DROP_POD') showBanner(`P${ev.playerId + 1} DROP-POD CATCH-UP`, 1500);
    }
    audio.handle(world.events);
    acc -= FIXED_MS;
    steps++;
  }
  if (steps === 5) acc = 0;

  if (!world.stageComplete && !world.gameOver) {
    const bossCam = renderer.isBossOnCamera(world);
    bgm.setTrack(bossCam ? 'boss' : 'stage', world.stageId);
    if (bossCam && !wasBossOnCam) {
      // Stage 6 opens shielded: the objective is the flanking turrets.
      const shielded = world.stageId === 6 && world.enemies.some((e) => e.kind === 'citadel_turret' && e.alive);
      showBanner(shielded ? 'DESTROY FLANK TURRETS!' : getStage(world.stageId).bossName, 2300); // boss entry title card
    }
    wasBossOnCam = bossCam;
    // Omega Citadel shield-shatter edge: both turrets down.
    if (world.stageId === 6) {
      const turrets = world.enemies.filter((e) => e.kind === 'citadel_turret' && e.alive).length;
      if (prevTurrets > 0 && turrets === 0) {
        const citadel = world.enemies.find((e) => e.kind === 'boss' && e.alive);
        showBanner('CORE SHIELD DOWN!', 2000);
        input.rumbleAll(0.85, 0.5, 380);
        if (citadel) renderer.burst(citadel.pos.x + citadel.w / 2, citadel.pos.y + citadel.h / 2, 0x67e8f9, 16);
      }
      prevTurrets = turrets;
    }
  }

  const alpha = Math.min(1, acc / FIXED_MS);
  renderer.draw(world, alpha);
  hud();

  if ((world.gameOver || world.stageComplete) && !endShown) {
    endShown = true;
    const stage = getStage(world.stageId);
    const maxStage = DEMO ? DEMO_MAX_STAGE : STAGES.length;
    const hasNext = world.stageId < maxStage;
    const demoFinished = DEMO && world.stageComplete && world.stageId >= DEMO_MAX_STAGE;
    if (world.stageComplete) {
      recordStageClear(world.stageId, world.score, world.timeMs, runDeaths);
      bgm.setTrack('victory');
      endTitle.textContent = demoFinished && !bossRush ? 'DEMO COMPLETE' : bossRush && !hasNext ? 'BOSS RUSH COMPLETE' : `STAGE ${world.stageId} CLEAR`;
      endText.textContent = demoFinished
        ? `DEMO COMPLETE — MORE IN THE FULL GAME · ${STAGES.filter((s) => s.id > DEMO_MAX_STAGE).map((s) => `S${s.id}: ${s.name}`).join(' · ')}`
        : `${stage.bossName} destroyed!`;
      badge1cc.classList.toggle('hidden', runDeaths > 0);
      nextStageBtn.classList.toggle('hidden', !hasNext);
      nextStageBtn.textContent = bossRush ? `NEXT BOSS (${world.stageId + 1}/${maxStage})` : `NEXT: STAGE ${world.stageId + 1}`;
    } else {
      endTitle.textContent = 'GAME OVER';
      endText.textContent = 'Press R or Play Again to redeploy.';
      badge1cc.classList.add('hidden');
      nextStageBtn.classList.add('hidden');
    }
    statsGrid.innerHTML = `
      <div class="stat-cell"><span>TIME</span><b>${formatTime(world.timeMs)}</b></div>
      <div class="stat-cell"><span>SCORE</span><b>${world.score}</b></div>
      <div class="stat-cell"><span>DEATHS</span><b>${runDeaths}</b></div>
      <div class="stat-cell"><span>DEFLECTS</span><b>${runDeflects}</b></div>
    `;
    endEl.classList.remove('hidden');
  }
  if (!world.gameOver && !world.stageComplete) endShown = false;
}

async function boot(): Promise<void> {
  const host = document.getElementById('game');
  const spritePromise = loadSprites();
  if (host) await renderer.init(host);
  renderer.attachSprites(await spritePromise);
  window.__GAME_DEBUG__ = {
    world: () => world,
    stepTicks: (n: number) => { for (let i = 0; i < n; i++) step(world, []); },
  };
  renderStageSelector();
  syncAudioUi();
  hud();
  requestAnimationFrame(frame);
}

void boot();
