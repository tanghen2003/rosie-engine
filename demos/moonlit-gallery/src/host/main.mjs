// @ts-check
// Browser entry: keyboard and gamepad into core's ReplaySession, the picture onto the
// canvas, the exhibit list beside it, and the determinism check. Everything generic comes
// from core and web.
import { InputMapper, ReplaySession } from '@rosie-engine/core';
import {
  ConsoleCanvas,
  STANDARD_AXES,
  STANDARD_GAMEPAD,
  bindInput,
  runFrameLoop,
} from '@rosie-engine/web';
import { MoonlitGallery, Screen } from '../game.mjs';
import { PAD } from '../sim/pad.mjs';
import { EXHIBITS } from '../content/exhibits.mjs';

const KEYS = PAD.bindings({
  ArrowUp: 'Up',
  KeyW: 'Up',
  ArrowDown: 'Down',
  KeyS: 'Down',
  ArrowLeft: 'Left',
  KeyA: 'Left',
  ArrowRight: 'Right',
  KeyD: 'Right',
  KeyQ: 'StrafeL',
  KeyE: 'StrafeR',
  KeyR: 'LookUp',
  PageUp: 'LookUp',
  KeyF: 'LookDown',
  PageDown: 'LookDown',
  Space: 'Mode',
  KeyM: 'Mode',
  Enter: 'Next',
  KeyN: 'Next',
  Backspace: 'Prev',
  KeyP: 'Prev',
  KeyX: 'Split',
  KeyV: 'Split',
});
const PADS = PAD.bindings({
  'pad-up': 'Up',
  'pad-down': 'Down',
  'pad-left': 'Left',
  'pad-right': 'Right',
  'pad-l': 'StrafeL',
  'pad-r': 'StrafeR',
  'pad-y': 'LookUp',
  'pad-b': 'LookDown',
  'pad-a': 'Mode',
  'pad-start': 'Next',
  'pad-select': 'Prev',
  'pad-x': 'Split',
});

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const canvas = /** @type {HTMLCanvasElement} */ ($('screen'));
const picture = new ConsoleCanvas(
  /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d')),
);
const status = $('status'),
  result = $('result'),
  list = $('exhibits');
const verifyBtn = /** @type {HTMLButtonElement} */ ($('verify'));

// The exhibit list: number, title and room; the current one is marked.
const items = EXHIBITS.map((ex, i) => {
  const li = document.createElement('li');
  li.textContent = `${ex.title.toLowerCase()} — ${ex.room.toLowerCase()}`;
  li.value = i + 1;
  list.append(li);
  return li;
});

const mapper = new InputMapper({ ...KEYS, ...PADS });
const input = bindInput(mapper, {
  keys: Object.keys(KEYS),
  gamepad: STANDARD_GAMEPAD,
  axes: [STANDARD_AXES[0], STANDARD_AXES[1]], // left stick: analog turning and walking
});

/** @type {ReplaySession<any, any, Screen, import('@rosie-engine/core').FrameInput>} */
const session = new ReplaySession({
  game: MoonlitGallery,
  output: new Screen(),
  createOutput: () => new Screen(),
  seed: 1,
  frameMs: 1000 / 60,
  readInput: () => mapper.sampleFrame(),
  idleInput: { held: 0 },
});

// Verification runs a few milliseconds per animation frame, so the page never freezes.
/** @type {ReturnType<typeof session.startVerify> | null} */
let verifying = null;
verifyBtn.addEventListener('click', () => {
  verifying ??= session.startVerify();
});
function continueVerify() {
  if (!verifying) return;
  const v = verifying.step(4);
  if (!v) {
    verifyBtn.textContent = `Verifying… ${Math.floor((100 * verifying.checked) / verifying.frames)}%`;
    return;
  }
  verifyBtn.textContent = 'Verify determinism';
  verifying = null;
  result.textContent =
    v.divergence === 0
      ? `Re-simulated all ${v.frames.toLocaleString()} frames from the start: every state hash matches the live session.`
      : `Replay diverged at frame ${v.divergence}.`;
}

let lastStatus = 0,
  shown = -1;
picture.draw(session.output);
runFrameLoop((now) => {
  input.poll();
  continueVerify();
  if (!session.pump(now)) return;
  picture.draw(session.output);
  const s = session.harness.state;
  if (s.exhibit !== shown) {
    items.forEach((li, i) => li.classList.toggle('here', i === s.exhibit));
    shown = s.exhibit;
  }
  verifyBtn.disabled = !!verifying || session.harness.frame === 0;
  if (now - lastStatus > 250) {
    lastStatus = now;
    status.textContent = `Frame ${session.harness.frame.toLocaleString()} · state hash ${session.lastHash ?? '—'}`;
  }
});
