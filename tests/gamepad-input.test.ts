// Gamepad robustness (Kazuo's report: controller could not jump, and
// D-pad left felt wrong on his Android + pad setup). The input layer now:
//  1. counts a button as pressed when only its analog `value` is reported
//     (some Android/WebView stacks never set `pressed`),
//  2. assigns players to CONNECTED pads in order, skipping phantom slots
//     (a virtual pad at index 0 must not steal P1),
//  3. reads the D-pad hat axis on non-standard pads (older stacks report
//     the D-pad as axes[9], not buttons 12-15).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InputManager, P1_BINDINGS, P2_BINDINGS } from '../src/input/input';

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
    const idle = fakePad({ index: 0 }); // connected, but never any input
    const active = fakePad({ index: 1, buttons: { 0: { pressed: true } }, axes: [0, 0, 0, 0] });
    const im = managerWithPads([idle, active]);
    const [p1] = im.sample(BINDINGS, 1);
    expect(p1?.jumpPressed).toBe(true); // the ACTIVE pad claimed slot 0
  });
});

describe('TV remote exclusion', () => {
  it('a TV remote showing input never claims P1; the real pad does', () => {
    const remote = fakePad({ index: 0, id: 'TV Remote', buttonCount: 8, axes: [], buttons: { 0: { pressed: true } } });
    const ds4 = fakePad({ index: 1, buttons: { 0: { pressed: true } }, axes: [0, 0, 0, 0] });
    const im = managerWithPads([remote, ds4]);
    const [p1] = im.sample(BINDINGS, 1);
    expect(p1?.jumpPressed).toBe(true); // driven by the DS4, not the remote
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

describe('remappable pad bindings', () => {
  it('a remapped jump button replaces the default', () => {
    const im = managerWithPads([fakePad({ buttons: { 2: { pressed: true } } })]);
    im.padBindings = { jump: 2, fire: 0, dash: 1, deflect: 3, aimLock: 4, swap: 5 };
    const [p1] = im.sample(BINDINGS, 1);
    expect(p1?.jumpPressed).toBe(true);
    expect(p1?.fireHeld).toBe(false); // button 0 is no longer jump; fire moved to 0 but button 2 is held
  });
});
