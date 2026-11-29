// Input: keyboard + 1-4 gamepads, fully remappable bindings, P1-P4 local co-op.
// Produces pure PlayerInput structs — sim never sees DOM/gamepad APIs.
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

export class InputManager {
  private keys = new Set<string>();
  private prev = new Map<string, boolean>();
  private captureCb: ((code: string) => void) | null = null;
  joinedMask = 1; // bitmask of joined players (P1 always bit 0)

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

  get desiredPlayerCount(): PlayerCount {
    // Poll pads 1..3 for Start/A press to allow live controller drop-in.
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (let idx = 1; idx < 4; idx++) {
      const pad = pads[idx];
      if (pad && ((pad.buttons[0]?.pressed ?? false) || (pad.buttons[9]?.pressed ?? false))) {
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

  pollGamepadPause(): boolean {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (let i = 0; i < 4; i++) {
      const pad = pads[i];
      const now = pad?.buttons[9]?.pressed ?? false;
      const key = `pad${i}start`;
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
    // Gamepad: stick/dpad move, RT/X fire, A jump, B dash, Y deflect, LB aim-lock, RB swap.
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads[padIndex];
    if (pad) {
      const ax = pad.axes[0] ?? 0; const ay = pad.axes[1] ?? 0;
      if (Math.abs(ax) > 0.25) mx = ax > 0 ? 1 : -1;
      if (Math.abs(ay) > 0.35) my = ay > 0 ? 1 : -1;
      if (pad.buttons[14]?.pressed) mx = -1;
      if (pad.buttons[15]?.pressed) mx = 1;
      if (pad.buttons[12]?.pressed) my = -1;
      if (pad.buttons[13]?.pressed) my = 1;
      const jumpNow = pad.buttons[0]?.pressed ?? false;
      input.jumpHeld = input.jumpHeld || jumpNow;
      input.jumpPressed = input.jumpPressed || this.padEdge(padIndex, 'jump', jumpNow);
      input.fireHeld = input.fireHeld || (pad.buttons[7]?.pressed ?? false) || (pad.buttons[2]?.pressed ?? false);
      input.dashPressed = input.dashPressed || this.padEdge(padIndex, 'dash', pad.buttons[1]?.pressed ?? false);
      input.deflectPressed = input.deflectPressed || this.padEdge(padIndex, 'deflect', pad.buttons[3]?.pressed ?? false);
      input.swapPressed = input.swapPressed || this.padEdge(padIndex, 'swap', pad.buttons[5]?.pressed ?? false);
      input.aimLockHeld = input.aimLockHeld || (pad.buttons[4]?.pressed ?? false);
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
