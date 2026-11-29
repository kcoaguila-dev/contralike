// Gamepad robustness, TV remote exclusion, raw Sony normalization, conflict auto-swap,
// glyph family auto-detection, smart R2 secondary fire, stick deadzone, and disconnect pause.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PAD_BINDINGS,
  InputManager,
  P1_BINDINGS,
  P2_BINDINGS,
  PAD_PRESETS,
  detectPadFamily,
  isSecondaryR2FireAvailable,
  padButtonLabel,
  remapPadBinding,
} from '../src/input/input';

type FakeBtn = { pressed: boolean; value: number };
function fakePad(opts: {
  index?: number; mapping?: string; id?: string;
  buttons?: Record<number, Partial<FakeBtn>>;
  buttonCount?: number;
  axes?: number[];
}): Gamepad {
  const buttons: FakeBtn[] = Array.from({ length: opts.buttonCount ?? 17 }, (_, i) => ({
    pressed: opts.buttons?.[i]?.pressed ?? false,
    value: opts.buttons?.[i]?.value ?? (opts.buttons?.[i]?.pressed ? 1 : 0),
  }));
  return {
    index: opts.index ?? 0, id: opts.id ?? 'Wireless Controller',
    mapping: opts.mapping ?? 'standard',
    buttons, axes: opts.axes ?? [0, 0, 0, 0],
  } as unknown as Gamepad;
}

function managerWithPads(pads: (Gamepad | null)[]): InputManager {
  vi.stubGlobal('window', { addEventListener: () => undefined });
  vi.stubGlobal('navigator', { getGamepads: () => pads });
  return new InputManager();
}
const BINDINGS = { p1: P1_BINDINGS, p2: P2_BINDINGS };

afterEach(() => vi.unstubAllGlobals());

describe('gamepad input robustness', () => {
  it('jump registers when the pad reports value without pressed', () => {
    const im = managerWithPads([fakePad({ buttons: { 0: { pressed: false, value: 1 } } })]);
    const [p1] = im.sample(BINDINGS, 1);
    expect(p1?.jumpHeld).toBe(true);
    expect(p1?.jumpPressed).toBe(true);
    const [p1b] = im.sample(BINDINGS, 1); // held: no fresh edge
    expect(p1b?.jumpPressed).toBe(false);
  });

  it('a phantom pad at index 0 does not steal P1 from the real pad', () => {
    const real = fakePad({ index: 1, buttons: { 0: { pressed: true } }, axes: [-1, 0, 0, 0] });
    const im = managerWithPads([null, real]);
    const [p1] = im.sample(BINDINGS, 1);
    expect(p1?.moveX).toBe(-1);
    expect(p1?.jumpPressed).toBe(true);
  });

  it('standard pads keep the classic layout (Cross jumps, Circle dashes)', () => {
    const im = managerWithPads([fakePad({ buttons: { 0: { pressed: true }, 1: { pressed: true } } })]);
    const [p1] = im.sample(BINDINGS, 1);
    expect(p1?.jumpPressed).toBe(true);
    expect(p1?.dashPressed).toBe(true);
  });

  it('D-pad left works via the hat axis on non-standard pads', () => {
    const axes = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.714]; // hat: left
    const im = managerWithPads([fakePad({ mapping: '', axes })]);
    const [p1] = im.sample(BINDINGS, 1);
    expect(p1?.moveX).toBe(-1);
  });

  it('hat axis is ignored on standard-mapping pads (no phantom inputs)', () => {
    const axes = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.714];
    const im = managerWithPads([fakePad({ mapping: 'standard', axes })]);
    const [p1] = im.sample(BINDINGS, 1);
    expect(p1?.moveX).toBe(0);
  });
});

describe('activity-based pad claiming', () => {
  it('an idle non-null pad cannot steal P1 from the pad actually being used', () => {
    const idle = fakePad({ index: 0 });
    const active = fakePad({ index: 1, buttons: { 0: { pressed: true } }, axes: [0, 0, 0, 0] });
    const im = managerWithPads([idle, active]);
    const [p1] = im.sample(BINDINGS, 1);
    expect(p1?.jumpPressed).toBe(true);
  });
});

describe('TV remote exclusion', () => {
  it('a TV remote showing input never claims P1; the real pad does', () => {
    const remote = fakePad({ index: 0, id: 'TV Remote', buttonCount: 8, axes: [], buttons: { 0: { pressed: true } } });
    const ds4 = fakePad({ index: 1, buttons: { 0: { pressed: true } }, axes: [0, 0, 0, 0] });
    const im = managerWithPads([remote, ds4]);
    const [p1] = im.sample(BINDINGS, 1);
    expect(p1?.jumpPressed).toBe(true);
  });
});

describe('raw Sony layout (unmapped DS4 over Bluetooth)', () => {
  it('Cross on raw index 1 jumps; raw index 0 is Square (fire), not jump', () => {
    const cross = managerWithPads([fakePad({ id: 'Wireless Controller', mapping: '', buttons: { 1: { pressed: true } } })]);
    const [p1] = cross.sample(BINDINGS, 1);
    expect(p1?.jumpPressed).toBe(true);
    const square = managerWithPads([fakePad({ id: 'Wireless Controller', mapping: '', buttons: { 0: { pressed: true } } })]);
    const [q1] = square.sample(BINDINGS, 1);
    expect(q1?.jumpPressed).toBe(false);
    expect(q1?.fireHeld).toBe(true);
  });
});

describe('remappable pad bindings, conflict auto-swap, presets & deadzone', () => {
  it('a remapped jump button replaces the default', () => {
    const im = managerWithPads([fakePad({ buttons: { 2: { pressed: true } } })]);
    im.padBindings = { jump: 2, fire: 0, dash: 1, deflect: 3, aimLock: 4, swap: 5 };
    const [p1] = im.sample(BINDINGS, 1);
    expect(p1?.jumpPressed).toBe(true);
    expect(p1?.fireHeld).toBe(false);
  });

  it('auto-swaps conflicting buttons when remapping so no two actions double-bind', () => {
    const swapped = remapPadBinding(DEFAULT_PAD_BINDINGS, 'fire', 0);
    expect(swapped.fire).toBe(0);
    expect(swapped.jump).toBe(2);
  });

  it('disables secondary R2 fire when another action is bound to R2', () => {
    expect(isSecondaryR2FireAvailable(DEFAULT_PAD_BINDINGS)).toBe(true);
    const dashOnR2 = { ...DEFAULT_PAD_BINDINGS, dash: 7 };
    expect(isSecondaryR2FireAvailable(dashOnR2)).toBe(false);
    const im = managerWithPads([fakePad({ buttons: { 7: { pressed: true } } })]);
    im.padBindings = dashOnR2;
    const [p1] = im.sample(BINDINGS, 1);
    expect(p1?.dashPressed).toBe(true);
    expect(p1?.fireHeld).toBe(false);
  });

  it('respects configurable stick deadzone and modern trigger preset', () => {
    const im = managerWithPads([fakePad({ axes: [0.32, 0, 0, 0], buttons: { 7: { pressed: true } } })]);
    im.deadzone = 0.4;
    im.padBindings = { ...PAD_PRESETS.modern };
    const [p1] = im.sample(BINDINGS, 1);
    expect(p1?.moveX).toBe(0);
    expect(p1?.fireHeld).toBe(true);
  });

  it('detects PlayStation, Xbox, Switch, and Generic controller glyph families', () => {
    expect(detectPadFamily('Sony Interactive Entertainment Wireless Controller (054c)')).toBe('playstation');
    expect(detectPadFamily('Xbox Wireless Controller (Vendor: 045e)')).toBe('xbox');
    expect(detectPadFamily('Nintendo Switch Pro Controller (057e)')).toBe('switch');
    expect(detectPadFamily('Generic USB Gamepad')).toBe('generic');
    expect(padButtonLabel(0, 'playstation')).toBe('✕');
    expect(padButtonLabel(0, 'xbox')).toBe('A');
    expect(padButtonLabel(0, 'switch')).toBe('B');
  });

  it('reports disconnected player slot when an active controller drops out', () => {
    const pad = fakePad({ index: 0, buttons: { 0: { pressed: true } } });
    const pads: (Gamepad | null)[] = [pad];
    vi.stubGlobal('window', { addEventListener: () => undefined });
    vi.stubGlobal('navigator', { getGamepads: () => pads });
    const im = new InputManager();
    im.sample(BINDINGS, 1); // claims slot 0
    expect(im.consumeDisconnectedSlot()).toBeNull();
    pads[0] = null; // disconnect!
    expect(im.consumeDisconnectedSlot()).toBe(0);
    expect(im.consumeDisconnectedSlot()).toBeNull();
  });
});

describe('rumble + join hints (WP1.3)', () => {
  it('rumble pulses the claimed pad only when enabled', () => {
    const calls: unknown[] = [];
    const pad = fakePad({ index: 0, buttons: { 0: { pressed: true } } });
    (pad as unknown as { vibrationActuator: unknown }).vibrationActuator = {
      playEffect: (_t: string, p: Record<string, number>) => { calls.push(p); return Promise.resolve(); },
    };
    const im = managerWithPads([pad]);
    im.sample(BINDINGS, 1); // activity claims slot 0
    im.rumble(0, 0.8, 0.4, 180);
    expect(calls).toHaveLength(1);
    im.setRumbleEnabled(false);
    im.rumble(0, 0.8, 0.4, 180);
    expect(calls).toHaveLength(1);
    im.setRumbleEnabled(true);
  });

  it('rumble no-ops safely when the pad has no actuator', () => {
    const pad = fakePad({ index: 0, buttons: { 0: { pressed: true } } });
    const im = managerWithPads([pad]);
    im.sample(BINDINGS, 1);
    expect(() => im.rumble(0, 1, 1, 100)).not.toThrow();
    expect(() => im.rumbleAll(1, 1, 100)).not.toThrow();
  });

  it('join hint names the next slot with the waiting pad\u2019s own glyphs', () => {
    const p1 = fakePad({ index: 0, id: 'Wireless Controller', buttons: { 0: { pressed: true } } });
    const p2 = fakePad({ index: 1, id: 'Xbox Wireless Controller (Vendor: 045e)', buttons: {} });
    const im = managerWithPads([p1, p2]);
    im.sample(BINDINGS, 1);
    const hint = im.joinHint(1);
    expect(hint?.slot).toBe(1);
    expect(hint?.label).toBe('MENU'); // Xbox name for button 9
  });
});

describe('joinHint spare-pad gate', () => {
  it('one unclaimed pad with 1 active player returns null (it would claim P1, not join as P2)', () => {
    const solo = fakePad({ index: 0, id: 'Wireless Controller', buttons: {} });
    const im = managerWithPads([solo]);
    expect(im.joinHint(1)).toBeNull();
  });

  it('two real pads with 1 active player returns the P2 hint', () => {
    const p1 = fakePad({ index: 0, id: 'Wireless Controller', buttons: { 0: { pressed: true } } });
    const p2 = fakePad({ index: 1, id: 'Wireless Controller', buttons: {} });
    const im = managerWithPads([p1, p2]);
    im.sample(BINDINGS, 1);
    const hint = im.joinHint(1);
    expect(hint?.slot).toBe(1);
    expect(hint?.label).toBe('OPTIONS');
  });
});
