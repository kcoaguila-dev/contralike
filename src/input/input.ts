// Input: keyboard + gamepad, fully remappable bindings, P1/P2 from day 1.
// Produces pure PlayerInput structs — sim never sees DOM/gamepad APIs.
import type { PlayerInput } from '../sim/types';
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
  p2Joined = false;
  /** Player ids (1 = P2, 2 = P3, 3 = P4) that have requested a live join. */
  readonly joinRequests = new Set<number>();

  constructor() {
    window.addEventListener('keydown', (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      this.keys.add(e.code);
      if (e.code === 'Enter') { this.p2Joined = true; this.joinRequests.add(1); }
      if (e.code === 'F3') this.joinRequests.add(2);
      if (e.code === 'F4') this.joinRequests.add(3);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  private held(code: string): boolean { return this.keys.has(code); }
  private pressed(code: string): boolean {
    const now = this.keys.has(code);
    const was = this.prev.get(code) ?? false;
    return now && !was;
  }

  private fromBindings(b: Bindings | null, padIndex: number | null): PlayerInput {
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
    // Gamepad: left stick/dpad move, RT fire by default (spec), A jump,
    // B dash, X deflect, LB aim-lock, Y swap.
    if (padIndex !== null) {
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
        input.jumpPressed = input.jumpPressed || (jumpNow && !(this.prev.get(`pad${padIndex}jump`) ?? false));
        this.prev.set(`pad${padIndex}jump`, jumpNow);
        input.fireHeld = input.fireHeld || (pad.buttons[7]?.pressed ?? false) || (pad.buttons[2]?.pressed ?? false);
        input.dashPressed = input.dashPressed || (pad.buttons[1]?.pressed ?? false);
        input.deflectPressed = input.deflectPressed || (pad.buttons[3]?.pressed ?? false);
        input.aimLockHeld = input.aimLockHeld || (pad.buttons[4]?.pressed ?? false);
      }
    }
    input.moveX = (mx === 0 ? 0 : mx > 0 ? 1 : -1) as -1 | 0 | 1;
    input.moveY = (my === 0 ? 0 : my > 0 ? 1 : -1) as -1 | 0 | 1;
    return input;
  }

  sample(bindings: { p1: Bindings; p2: Bindings }, playerCount: number): PlayerInput[] {
    // Live-join polling: Start (9) or A (0) on gamepad N joins player N+1
    // (pad 1 -> P2, pad 2 -> P3, pad 3 -> P4). F3/F4 do the same on desktop.
    if (navigator.getGamepads) {
      const pads = navigator.getGamepads();
      for (let padIdx = 1; padIdx <= 3; padIdx++) {
        const pad = pads[padIdx];
        if (pad && (pad.buttons[9]?.pressed || pad.buttons[0]?.pressed)) {
          this.joinRequests.add(padIdx);
          if (padIdx === 1) this.p2Joined = true;
        }
      }
    }
    // P1: keyboard 1 + pad 0. P2: keyboard 2 + pad 1. P3/P4: pads 2/3 only.
    const out = [this.fromBindings(bindings.p1, 0)];
    if (playerCount >= 2) out.push(this.fromBindings(bindings.p2, 1));
    if (playerCount >= 3) out.push(this.fromBindings(null, 2));
    if (playerCount >= 4) out.push(this.fromBindings(null, 3));
    // Snapshot pressed-state for next frame's edge detection.
    for (const code of this.keys) this.prev.set(code, true);
    for (const code of [...this.prev.keys()]) if (!code.startsWith('pad') && !this.keys.has(code)) this.prev.set(code, false);
    return out;
  }
}
