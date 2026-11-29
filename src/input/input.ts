// Input: keyboard + 1-4 gamepads, fully remappable bindings, conflict auto-swap,
// PlayStation/Xbox/Switch glyph auto-detection, stick deadzone, presets, and
// disconnect detection. Produces pure PlayerInput structs — sim never sees DOM/gamepad APIs.
import type { PlayerCount, PlayerInput } from '../sim/types';
import { NEUTRAL_INPUT } from '../sim/types';

export interface Bindings {
  left: string; right: string; up: string; down: string;
  jump: string; fire: string; dash: string; deflect: string; aimLock: string; swap: string;
}

export const P1_BINDINGS: Bindings = {
  left: 'KeyA', right: 'KeyD', up: 'KeyW', down: 'KeyS',
  jump: 'Space', fire: 'KeyJ', dash: 'KeyK', deflect: 'KeyL', aimLock: 'KeyI', swap: 'KeyU',
};
export const P2_BINDINGS: Bindings = {
  left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown',
  jump: 'Numpad0', fire: 'Numpad1', dash: 'Numpad2', deflect: 'Numpad3', aimLock: 'Numpad5', swap: 'Numpad4',
};

const STORAGE_KEY = 'contralike-bindings-v1';

export function loadBindings(): { p1: Bindings; p2: Bindings } {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<{ p1: Bindings; p2: Bindings }>;
      return { p1: { ...P1_BINDINGS, ...parsed.p1 }, p2: { ...P2_BINDINGS, ...parsed.p2 } };
    }
  } catch { /* fall through to defaults */ }
  return { p1: { ...P1_BINDINGS }, p2: { ...P2_BINDINGS } };
}

export function saveBindings(b: { p1: Bindings; p2: Bindings }): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(b)); } catch { /* private mode */ }
}

/** Gamepad button assignments (logical/standard-layout indices, shared
 *  by all pads). Fully remappable from the pause menu. */
export interface PadBindings { jump: number; fire: number; dash: number; deflect: number; aimLock: number; swap: number }

export const PAD_PRESETS: Record<'classic' | 'modern', PadBindings> = {
  classic: { jump: 0, fire: 2, dash: 1, deflect: 3, aimLock: 4, swap: 5 },
  modern: { jump: 0, fire: 7, dash: 1, deflect: 2, aimLock: 6, swap: 5 },
};

export const DEFAULT_PAD_BINDINGS: PadBindings = { ...PAD_PRESETS.classic };

const PAD_STORAGE_KEY = 'contralike-pad-bindings-v1';
const PAD_DEADZONE_KEY = 'contralike-pad-deadzone-v1';
export const DEFAULT_PAD_DEADZONE = 0.25;

export function loadPadBindings(): PadBindings {
  try {
    const raw = localStorage.getItem(PAD_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PadBindings>;
      const out = { ...DEFAULT_PAD_BINDINGS };
      for (const k of Object.keys(out) as (keyof PadBindings)[]) {
        const v = parsed[k];
        if (typeof v === 'number' && v >= 0 && v <= 17) out[k] = Math.floor(v);
      }
      return out;
    }
  } catch { /* fall through to defaults */ }
  return { ...DEFAULT_PAD_BINDINGS };
}

export function savePadBindings(b: PadBindings): void {
  try { localStorage.setItem(PAD_STORAGE_KEY, JSON.stringify(b)); } catch { /* private mode */ }
}

export function clampDeadzone(v: number): number {
  return Math.max(0.1, Math.min(0.5, Math.round(v * 100) / 100));
}

export function loadPadDeadzone(): number {
  try {
    const raw = localStorage.getItem(PAD_DEADZONE_KEY);
    if (raw) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) return clampDeadzone(parsed);
    }
  } catch { /* ignore */ }
  return DEFAULT_PAD_DEADZONE;
}

export function savePadDeadzone(v: number): void {
  try { localStorage.setItem(PAD_DEADZONE_KEY, String(clampDeadzone(v))); } catch { /* ignore */ }
}

/** Remap an action to `newButton` with automatic conflict swap so two
 *  actions never silently double-bind onto the same physical button. */
export function remapPadBinding(
  current: PadBindings,
  action: keyof PadBindings,
  newButton: number,
): PadBindings {
  const prevButton = current[action];
  const next: PadBindings = { ...current, [action]: newButton };
  for (const key of Object.keys(current) as (keyof PadBindings)[]) {
    if (key !== action && current[key] === newButton) {
      next[key] = prevButton;
    }
  }
  return next;
}

/** True when R2 (index 7) is unused by any action and can safely act as secondary Fire. */
export function isSecondaryR2FireAvailable(pb: PadBindings): boolean {
  return (
    pb.jump !== 7 &&
    pb.fire !== 7 &&
    pb.dash !== 7 &&
    pb.deflect !== 7 &&
    pb.aimLock !== 7 &&
    pb.swap !== 7
  );
}

export type PadFamily = 'playstation' | 'xbox' | 'switch' | 'generic';

export function detectPadFamily(id: string): PadFamily {
  if (/045e|xbox|xinput|microsoft/i.test(id)) return 'xbox';
  if (/057e|nintendo|switch|joy-con|pro controller/i.test(id)) return 'switch';
  if (/054c|dualshock|dualsense|wireless controller|playstation|ps4|ps5|sony/i.test(id)) return 'playstation';
  return 'generic';
}

const FAMILY_LABELS: Record<PadFamily, Record<number, string>> = {
  playstation: {
    0: '✕', 1: '○', 2: '□', 3: '△', 4: 'L1', 5: 'R1', 6: 'L2', 7: 'R2',
    8: 'SHARE', 9: 'OPTIONS', 10: 'L3', 11: 'R3', 12: 'D-UP', 13: 'D-DN', 14: 'D-LT', 15: 'D-RT', 16: 'PS', 17: 'TOUCH',
  },
  xbox: {
    0: 'A', 1: 'B', 2: 'X', 3: 'Y', 4: 'LB', 5: 'RB', 6: 'LT', 7: 'RT',
    8: 'VIEW', 9: 'MENU', 10: 'LS', 11: 'RS', 12: 'D-UP', 13: 'D-DN', 14: 'D-LT', 15: 'D-RT', 16: 'XBOX', 17: 'BTN 17',
  },
  switch: {
    0: 'B', 1: 'A', 2: 'Y', 3: 'X', 4: 'L', 5: 'R', 6: 'ZL', 7: 'ZR',
    8: 'MINUS', 9: 'PLUS', 10: 'L3', 11: 'R3', 12: 'D-UP', 13: 'D-DN', 14: 'D-LT', 15: 'D-RT', 16: 'HOME', 17: 'CAP',
  },
  generic: {
    0: 'B0', 1: 'B1', 2: 'B2', 3: 'B3', 4: 'L1', 5: 'R1', 6: 'L2', 7: 'R2',
    8: 'SEL', 9: 'START', 10: 'L3', 11: 'R3', 12: 'D-UP', 13: 'D-DN', 14: 'D-LT', 15: 'D-RT', 16: 'HOME', 17: 'B17',
  },
};

export function padButtonLabel(index: number, family: PadFamily = 'playstation'): string {
  return FAMILY_LABELS[family][index] ?? `B${index}`;
}

/** Defensive button read: some Android/WebView pads report the analog
 *  value without ever setting `pressed`. Either signal counts. */
const SONY_RAW_BUTTON_MAP = [1, 2, 0, 3, 4, 5, 6, 7, 8, 9, 10, 11, 14, 15, 16, 17, 12, 13];

function isRawSonyPad(pad: Gamepad): boolean {
  return pad.mapping !== 'standard' && /054c|wireless controller|dualshock|sony/i.test(pad.id);
}

export function padButton(pad: Gamepad, index: number): boolean {
  // A DualShock 4 over Bluetooth on stacks that report mapping "" uses
  // the raw Sony order (0=Square 1=Cross 2=Circle 3=Triangle): Cross —
  // jump — physically lands on buttons[1]. Reorder to standard layout.
  if (isRawSonyPad(pad)) {
    if (index === 6 || index === 7) {
      const axis = pad.axes[index === 6 ? 3 : 4] ?? -1;
      const b = pad.buttons[SONY_RAW_BUTTON_MAP[index] ?? index];
      return (!!b && (b.pressed || b.value > 0.4)) || (axis + 1) / 2 > 0.4;
    }
    const b = pad.buttons[SONY_RAW_BUTTON_MAP[index] ?? index];
    return !!b && (b.pressed || b.value > 0.4);
  }
  const b = pad.buttons[index];
  return !!b && (b.pressed || b.value > 0.4);
}

const RUMBLE_KEY = 'contralike-rumble-v1';

export function loadRumbleEnabled(): boolean {
  try { return localStorage.getItem(RUMBLE_KEY) !== 'off'; } catch { return true; }
}

export function saveRumbleEnabled(on: boolean): void {
  try { localStorage.setItem(RUMBLE_KEY, on ? 'on' : 'off'); } catch { /* storage unavailable */ }
}

interface HapticPad { vibrationActuator?: { playEffect?: (type: string, params: Record<string, number>) => Promise<void> } }

export class InputManager {
  private keys = new Set<string>();
  private prev = new Map<string, boolean>();
  private captureCb: ((code: string) => void) | null = null;
  joinedMask = 1; // bitmask of joined players (P1 always bit 0)
  deadzone: number = loadPadDeadzone();
  rumbleOn: boolean = loadRumbleEnabled();
  private disconnectedSlot: number | null = null;

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (this.captureCb) {
        e.preventDefault();
        const cb = this.captureCb;
        this.captureCb = null;
        if (e.code !== 'Escape') cb(e.code);
        return;
      }
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'F3', 'F4'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      if (e.code === 'Enter') this.joinedMask |= 2; // P2 join
      if (e.code === 'F3') this.joinedMask |= 4;    // P3 join (desktop test / keyboard)
      if (e.code === 'F4') this.joinedMask |= 8;    // P4 join (desktop test / keyboard)
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  get p2Joined(): boolean { return (this.joinedMask & 2) !== 0; }

  private padSlots = new Map<number, number>(); // Gamepad.index -> player slot

  /** Shape test for a real game controller: analog sticks (2+ axes)
   *  and a full button cluster (10+). TV remotes enumerate as gamepads
   *  on Android TV but have no sticks — they must never become a player. */
  static isRealGamepad(pad: Gamepad): boolean {
    if (/remote/i.test(pad.id)) return false;
    return pad.axes.length >= 4 && pad.buttons.length >= 10;
  }

  private static padHasActivity(pad: Gamepad): boolean {
    for (let i = 0; i < pad.buttons.length; i++) if (padButton(pad, i)) return true;
    for (let i = 0; i < pad.axes.length; i++) if (Math.abs(pad.axes[i] ?? 0) > 0.4) return true;
    return false;
  }

  /** Player slots are claimed by ACTIVITY, not enumeration order: the
   *  first pad to show any input takes the lowest free slot. Phantom or
   *  virtual pads (an Android quirk) never show input, so they can no
   *  longer steal P1 while the real pad silently drives nobody. */
  private connectedPads(): (Gamepad | undefined)[] {
    const raw = navigator.getGamepads ? navigator.getGamepads() : [];
    const connected: Gamepad[] = [];
    for (const p of raw) if (p) connected.push(p);
    for (const [gi, slot] of [...this.padSlots.entries()]) {
      if (!connected.some((p) => p.index === gi)) {
        this.padSlots.delete(gi);
        if (this.disconnectedSlot === null) this.disconnectedSlot = slot;
      }
    }
    for (const pad of connected) {
      if (this.padSlots.has(pad.index)) continue;
      if (!InputManager.isRealGamepad(pad)) continue;
      if (!InputManager.padHasActivity(pad)) continue;
      const used = new Set(this.padSlots.values());
      let slot = 0;
      while (slot < 4 && used.has(slot)) slot++;
      if (slot < 4) this.padSlots.set(pad.index, slot);
    }
    const bySlot: (Gamepad | undefined)[] = [undefined, undefined, undefined, undefined];
    for (const pad of connected) {
      const s = this.padSlots.get(pad.index);
      if (s !== undefined) bySlot[s] = pad;
    }
    return bySlot;
  }

  setRumbleEnabled(on: boolean): void {
    this.rumbleOn = on;
    saveRumbleEnabled(on);
  }

  /** Fire-and-forget dual-rumble pulse on the pad claimed by `slot`.
   *  No-ops when rumble is off, the slot has no pad, or the pad/stack
   *  has no vibration actuator (most TV browsers) — never throws. */
  rumble(slot: number, strong: number, weak: number, durationMs: number): void {
    if (!this.rumbleOn) return;
    const pad = this.connectedPads()[slot] as unknown as HapticPad | undefined;
    const act = pad?.vibrationActuator;
    if (!act?.playEffect) return;
    try {
      void act.playEffect('dual-rumble', { duration: durationMs, strongMagnitude: strong, weakMagnitude: weak }).catch(() => undefined);
    } catch { /* actuator rejected synchronously — ignore */ }
  }

  rumbleAll(strong: number, weak: number, durationMs: number): void {
    for (let s = 0; s < 4; s++) this.rumble(s, strong, weak, durationMs);
  }

  /** If another real pad is connected beyond the active players, return
   *  the join prompt for the next slot using THAT pad's own button
   *  glyphs (OPTIONS on PlayStation, MENU on Xbox, + on Switch). */
  joinHint(activePlayers: number): { slot: number; label: string } | null {
    if (activePlayers >= 4) return null;
    const bySlot = this.connectedPads();
    for (let idx = activePlayers; idx < 4; idx++) {
      const pad = bySlot[idx];
      if (pad) return { slot: activePlayers, label: padButtonLabel(9, detectPadFamily(pad.id)) };
    }
    const raw = navigator.getGamepads ? navigator.getGamepads() : [];
    const realPads = raw.filter((p): p is Gamepad => p !== null && InputManager.isRealGamepad(p));
    if (realPads.length <= activePlayers) return null;
    for (const p of realPads) {
      if (!this.padSlots.has(p.index)) {
        return { slot: activePlayers, label: padButtonLabel(9, detectPadFamily(p.id)) };
      }
    }
    return null;
  }

  /** Returns the 0-based player slot whose pad disconnected since the last check, or null. */
  consumeDisconnectedSlot(): number | null {
    this.connectedPads();
    const s = this.disconnectedSlot;
    this.disconnectedSlot = null;
    return s;
  }

  get desiredPlayerCount(): PlayerCount {
    // Poll pads 2..4 (by connection order) for Start/A to allow drop-in.
    const pads = this.connectedPads();
    for (let idx = 1; idx < 4; idx++) {
      const pad = pads[idx];
      if (pad && (padButton(pad, 0) || padButton(pad, 9))) {
        this.joinedMask |= 1 << idx;
      }
    }
    if (this.joinedMask & 8) return 4;
    if (this.joinedMask & 4) return 3;
    if (this.joinedMask & 2) return 2;
    return 1;
  }

  captureNextKey(cb: (code: string) => void): void {
    this.captureCb = cb;
  }

  cancelCapture(): void {
    this.captureCb = null;
  }

  padBindings: PadBindings = loadPadBindings();
  private padCaptureCb: ((index: number) => void) | null = null;

  captureNextPadButton(cb: (index: number) => void): void {
    this.padCaptureCb = cb;
  }

  cancelPadCapture(): void {
    this.padCaptureCb = null;
  }

  /** While a pad-binding capture is armed (pause menu), watch every
   *  real controller for the next button press and report its logical
   *  index. Called once per frame from the main loop. */
  servicePadCapture(): void {
    if (!this.padCaptureCb) return;
    const raw = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of raw) {
      if (!pad || !InputManager.isRealGamepad(pad)) continue;
      for (let i = 0; i < Math.min(18, pad.buttons.length); i++) {
        if (padButton(pad, i)) {
          const cb = this.padCaptureCb;
          this.padCaptureCb = null;
          cb(i);
          return;
        }
      }
    }
  }

  pollGamepadPause(): boolean {
    const pads = this.connectedPads();
    for (let i = 0; i < 4; i++) {
      const pad = pads[i];
      const now = pad ? padButton(pad, 9) : false;
      const key = `pad${pad?.index ?? i}start`;
      const was = this.prev.get(key) ?? false;
      this.prev.set(key, now);
      if (now && !was) return true;
    }
    return false;
  }

  private held(code: string): boolean { return this.keys.has(code); }
  private pressed(code: string): boolean {
    const now = this.keys.has(code);
    const was = this.prev.get(code) ?? false;
    return now && !was;
  }

  private padEdge(padIndex: number, name: string, now: boolean): boolean {
    const key = `pad${padIndex}${name}`;
    const was = this.prev.get(key) ?? false;
    this.prev.set(key, now);
    return now && !was;
  }

  private fromBindings(b: Bindings | null, padIndex: number): PlayerInput {
    const input: PlayerInput = { ...NEUTRAL_INPUT };
    let mx = 0; let my = 0;
    if (b) {
      if (this.held(b.left)) mx -= 1;
      if (this.held(b.right)) mx += 1;
      if (this.held(b.up)) my -= 1;
      if (this.held(b.down)) my += 1;
      input.jumpHeld = this.held(b.jump);
      input.jumpPressed = this.pressed(b.jump);
      input.fireHeld = this.held(b.fire);
      input.dashPressed = this.pressed(b.dash);
      input.deflectPressed = this.pressed(b.deflect);
      input.aimLockHeld = this.held(b.aimLock);
      input.swapPressed = this.pressed(b.swap);
    }
    const pad = this.connectedPads()[padIndex];
    if (pad) {
      const dzX = clampDeadzone(this.deadzone);
      const dzY = Math.min(0.6, dzX + 0.1);
      const ax = pad.axes[0] ?? 0; const ay = pad.axes[1] ?? 0;
      if (Math.abs(ax) > dzX) mx = ax > 0 ? 1 : -1;
      if (Math.abs(ay) > dzY) my = ay > 0 ? 1 : -1;
      if (padButton(pad, 14)) mx = -1;
      if (padButton(pad, 15)) mx = 1;
      if (padButton(pad, 12)) my = -1;
      if (padButton(pad, 13)) my = 1;
      // Non-standard pads (older Android/Bluetooth stacks) report the
      // D-pad as a hat axis instead of buttons 12-15 — read it as well.
      if (pad.mapping !== 'standard' && pad.axes.length > 9) {
        const hs = Math.round((pad.axes[9] ?? 0) * 7);
        if (hs === 3 || hs === 5 || hs === 7) mx = -1;
        if (hs === -1 || hs === -3 || hs === -5) mx = 1;
        if (hs === -7 || hs === -5 || hs === 7) my = -1;
        if (hs === -1 || hs === 1 || hs === 3) my = 1;
      }
      const pb = this.padBindings;
      const jumpNow = padButton(pad, pb.jump);
      input.jumpHeld = input.jumpHeld || jumpNow;
      input.jumpPressed = input.jumpPressed || this.padEdge(padIndex, 'jump', jumpNow);
      // R2 (7) acts as secondary fire only when no other action is bound to R2.
      const altR2Fire = isSecondaryR2FireAvailable(pb) && padButton(pad, 7);
      input.fireHeld = input.fireHeld || padButton(pad, pb.fire) || altR2Fire;
      input.dashPressed = input.dashPressed || this.padEdge(padIndex, 'dash', padButton(pad, pb.dash));
      input.deflectPressed = input.deflectPressed || this.padEdge(padIndex, 'deflect', padButton(pad, pb.deflect));
      input.swapPressed = input.swapPressed || this.padEdge(padIndex, 'swap', padButton(pad, pb.swap));
      input.aimLockHeld = input.aimLockHeld || padButton(pad, pb.aimLock);
    }
    input.moveX = (mx === 0 ? 0 : mx > 0 ? 1 : -1) as -1 | 0 | 1;
    input.moveY = (my === 0 ? 0 : my > 0 ? 1 : -1) as -1 | 0 | 1;
    return input;
  }

  sample(bindings: { p1: Bindings; p2: Bindings }, playerCount: number): PlayerInput[] {
    const count = Math.max(playerCount, this.desiredPlayerCount);
    const out: PlayerInput[] = [];
    for (let i = 0; i < count; i++) {
      const kb = i === 0 ? bindings.p1 : i === 1 ? bindings.p2 : null;
      out.push(this.fromBindings(kb, i));
    }
    for (const code of this.keys) this.prev.set(code, true);
    for (const code of [...this.prev.keys()]) if (!code.startsWith('pad') && !this.keys.has(code)) this.prev.set(code, false);
    return out;
  }
}
