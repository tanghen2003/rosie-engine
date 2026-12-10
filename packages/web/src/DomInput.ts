// Browser input → an InputMapper: keyboard codes, on-screen touch buttons and the first
// gamepad. Ids given to the mapper:
//   keyboard   the KeyboardEvent.code ('Space', 'ArrowLeft', ...)
//   touch      `touch-<name>` for an element with data-touch="<name>"
//   gamepad    the keys of the gamepad map ('pad-left', ...), see STANDARD_GAMEPAD
// Bind those ids to buttons in the mapper; ids without a binding are ignored there.
// Analog sticks and triggers (the `axes` option, see STANDARD_AXES) go to the mapper's
// setAxis after a dead zone and quantizing to AXIS_MIN..AXIS_MAX, so tapes hold integers.
import { AXIS_MAX, AXIS_MIN, InputMapper } from '@rosie-engine/core';

type GamepadLike = {
  buttons: readonly { pressed: boolean; value?: number }[];
  axes: readonly number[];
};
type GamepadMap = Readonly<Record<string, (pad: GamepadLike) => boolean>>;

const btn = (i: number) => (p: GamepadLike) => !!p.buttons[i]?.pressed;
// The W3C "standard" gamepad layout: d-pad or left stick, the four faces by position
// (a bottom, b right, x left, y top), the shoulders, Select/Start.
const STANDARD_GAMEPAD: GamepadMap = {
  'pad-left': (p) => btn(14)(p) || (p.axes[0] ?? 0) < -0.5,
  'pad-right': (p) => btn(15)(p) || (p.axes[0] ?? 0) > 0.5,
  'pad-up': (p) => btn(12)(p) || (p.axes[1] ?? 0) < -0.5,
  'pad-down': (p) => btn(13)(p) || (p.axes[1] ?? 0) > 0.5,
  'pad-a': btn(0),
  'pad-b': btn(1),
  'pad-x': btn(2),
  'pad-y': btn(3),
  'pad-l': btn(4),
  'pad-r': btn(5),
  'pad-select': btn(8),
  'pad-start': btn(9),
};

// Frame axis i is read by the i-th function, as -1..1 (a stick) or 0..1 (a trigger).
type GamepadAxisMap = readonly ((pad: GamepadLike) => number)[];

// Frame axis indexes of STANDARD_AXES. Sticks are -1 left/up to +1 right/down, as browsers
// report them; triggers 0 (released) to 1 (fully pulled), so 0..AXIS_MAX once quantized.
const STANDARD_AXIS = {
  LeftX: 0,
  LeftY: 1,
  RightX: 2,
  RightY: 3,
  LeftTrigger: 4,
  RightTrigger: 5,
} as const;
const stick = (i: number) => (p: GamepadLike) => p.axes[i] ?? 0;
const trigger = (i: number) => (p: GamepadLike) =>
  p.buttons[i]?.value ?? (p.buttons[i]?.pressed ? 1 : 0);
const STANDARD_AXES: GamepadAxisMap = [
  stick(0),
  stick(1),
  stick(2),
  stick(3),
  trigger(6),
  trigger(7),
];

// Default dead zone: worn sticks rest a little off center.
const DEFAULT_DEAD_ZONE = 0.15;

// -1..1 → AXIS_MIN..AXIS_MAX. Values within `deadZone` of 0 are 0; the rest of the range is
// stretched so the edge of the dead zone is 0 and full tilt is AXIS_MIN or AXIS_MAX.
// Anything that is not a finite number (a broken driver) reads as 0.
function quantizeAxis(value: number, deadZone = DEFAULT_DEAD_ZONE): number {
  if (!(deadZone >= 0 && deadZone < 1)) throw new RangeError('dead zone');
  if (!Number.isFinite(value)) return 0;
  const mag = Math.min(1, Math.abs(value));
  if (mag <= deadZone) return 0;
  const scaled = (mag - deadZone) / (1 - deadZone);
  return value < 0 ? Math.round(scaled * AXIS_MIN) || 0 : Math.round(scaled * AXIS_MAX);
}

type Listenable = {
  addEventListener(type: string, fn: (e: Event) => void, opts?: unknown): void;
  removeEventListener(type: string, fn: (e: Event) => void): void;
};
type TouchButton = Listenable & { dataset: DOMStringMap; setPointerCapture?(id: number): void };

type DomInputOptions = {
  // Key codes the game uses: their default action is prevented and repeats ignored.
  keys: readonly string[];
  touchButtons?: Iterable<TouchButton>;
  gamepad?: GamepadMap;
  // Analog axes to record from the gamepad (frame axis i ← axes[i]); none by default.
  axes?: GamepadAxisMap;
  // Per-axis dead zone for `axes`, 0 to below 1 (default DEFAULT_DEAD_ZONE).
  deadZone?: number;
  // Event source for keys and focus loss (default: globalThis, i.e. window).
  target?: Listenable;
  getGamepads?: () => readonly (GamepadLike | null)[];
  // A user gesture happened (unlock audio here).
  onGesture?: () => void;
  // Any other key; return true to prevent its default action.
  onOtherKey?: (code: string) => boolean;
};

type DomInput = { poll(): void; flush(): void; dispose(): void };

function bindInput(mapper: InputMapper, o: DomInputOptions): DomInput {
  const target = o.target ?? (globalThis as unknown as Listenable);
  const keys = new Set(o.keys);
  const off: (() => void)[] = [];
  const on = (t: Listenable, type: string, fn: (e: Event) => void) => {
    t.addEventListener(type, fn);
    off.push(() => t.removeEventListener(type, fn));
  };
  on(target, 'keydown', (e) => {
    const k = e as KeyboardEvent;
    if (!keys.has(k.code)) {
      if (o.onOtherKey?.(k.code)) k.preventDefault();
      return;
    }
    k.preventDefault();
    o.onGesture?.();
    if (!k.repeat) mapper.press(k.code);
  });
  on(target, 'keyup', (e) => {
    const code = (e as KeyboardEvent).code;
    if (keys.has(code)) mapper.release(code);
  });
  // Browsers send no key-up to a page that lost focus.
  on(target, 'blur', () => releaseAll());
  // Pointers down on each touch id: a button is held until its last finger lifts.
  const touching = new Map<string, Set<number>>();
  for (const b of o.touchButtons ?? []) {
    const id = `touch-${b.dataset.touch ?? ''}`;
    const fingers = touching.get(id) ?? new Set<number>();
    touching.set(id, fingers);
    on(b, 'pointerdown', (e) => {
      e.preventDefault();
      o.onGesture?.();
      const pointer = (e as PointerEvent).pointerId;
      fingers.add(pointer);
      mapper.press(id);
      // Capture keeps the release on this button when the finger slides off. It is best
      // effort: it throws if the pointer is already gone, which must not lose the press.
      try {
        b.setPointerCapture?.(pointer);
      } catch {
        /* the press still counts */
      }
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
      on(b, type, (e) => {
        fingers.delete((e as PointerEvent).pointerId);
        if (!fingers.size) mapper.release(id);
      });
  }
  const releaseAll = () => {
    for (const fingers of touching.values()) fingers.clear();
    mapper.releaseAll();
  };
  const pads = o.getGamepads ?? (() => globalThis.navigator?.getGamepads?.() ?? []);
  const map = o.gamepad ?? {};
  const axes = o.axes ?? [];
  const deadZone = o.deadZone ?? DEFAULT_DEAD_ZONE;
  quantizeAxis(0, deadZone); // refuse a bad dead zone now, not on the first poll
  return {
    // Reads the gamepad; call once per animation frame, before the game samples input.
    poll() {
      const pad = [...pads()].find((p): p is GamepadLike => !!p);
      // An unplugged pad sends no release: let go of everything it was holding.
      for (const [id, pressed] of Object.entries(map)) {
        if (pad && pressed(pad)) mapper.press(id);
        else mapper.release(id);
      }
      // Likewise, an unplugged pad centers its axes.
      axes.forEach((read, i) => mapper.setAxis(i, pad ? quantizeAxis(read(pad), deadZone) : 0));
    },
    // Releases everything and drops pending changes (e.g. after a replay).
    flush() {
      releaseAll();
      mapper.sampleFrame();
    },
    dispose() {
      for (const f of off.splice(0)) f();
    },
  };
}

export {
  GamepadLike,
  GamepadMap,
  GamepadAxisMap,
  STANDARD_GAMEPAD,
  STANDARD_AXIS,
  STANDARD_AXES,
  DEFAULT_DEAD_ZONE,
  quantizeAxis,
  TouchButton,
  DomInputOptions,
  DomInput,
  bindInput,
};
