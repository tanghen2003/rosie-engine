// @ts-check
// Browser entry: keyboard, touch and gamepad into core's ReplaySession, the picture onto
// the canvas, and the replay check.
import { InputMapper, ReplaySession } from '@rosie-engine/core';
import { ConsoleCanvas, STANDARD_GAMEPAD, bindInput, runFrameLoop } from '@rosie-engine/web';
import { EraRift, EraScreen } from '../game.mjs';
import { PAD } from '../sim/pad.mjs';

const KEYS = PAD.bindings({
  ArrowLeft: 'Left',
  KeyA: 'Left',
  ArrowRight: 'Right',
  KeyD: 'Right',
  Space: 'Jump',
  ArrowUp: 'Jump',
  KeyW: 'Jump',
  KeyZ: 'Jump',
  KeyQ: 'RiftLeft',
  KeyE: 'RiftRight',
  KeyM: 'Mix',
});
const OTHER = PAD.bindings({
  'touch-left': 'Left',
  'touch-right': 'Right',
  'touch-jump': 'Jump',
  'touch-rift-left': 'RiftLeft',
  'touch-rift-right': 'RiftRight',
  'touch-mix': 'Mix',
  'pad-left': 'Left',
  'pad-right': 'Right',
  'pad-a': 'Jump',
  'pad-l': 'RiftLeft',
  'pad-r': 'RiftRight',
  'pad-x': 'Mix',
});

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const canvas = /** @type {HTMLCanvasElement} */ ($('screen'));
const picture = new ConsoleCanvas(
  /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d')),
);
const status = $('status'),
  verifyBtn = /** @type {HTMLButtonElement} */ ($('verify'));

const mapper = new InputMapper({ ...KEYS, ...OTHER });
const input = bindInput(mapper, {
  keys: Object.keys(KEYS),
  touchButtons: document.querySelectorAll('[data-touch]'),
  gamepad: STANDARD_GAMEPAD,
});

/** @type {ReplaySession<any, any, EraScreen, import('@rosie-engine/core').FrameInput>} */
const session = new ReplaySession({
  game: EraRift,
  output: new EraScreen(),
  createOutput: () => new EraScreen(),
  seed: 1,
  frameMs: 1000 / 60,
  readInput: () => mapper.sampleFrame(),
  idleInput: { held: 0 },
});

// The check runs a few milliseconds per animation frame, so the page never freezes.
/** @type {ReturnType<typeof session.startVerify> | null} */
let verifying = null;
verifyBtn.addEventListener('click', () => {
  verifying ??= session.startVerify();
});
function continueVerify() {
  if (!verifying) return;
  const v = verifying.step(4);
  if (!v) {
    status.textContent = `Replaying… ${Math.floor((100 * verifying.checked) / verifying.frames)}%`;
    return;
  }
  verifying = null;
  status.textContent =
    v.divergence === 0
      ? `All ${v.frames.toLocaleString()} frames replayed from your input with the same state.`
      : `The replay differs from frame ${v.divergence}.`;
}

picture.draw(session.output);
runFrameLoop((now) => {
  input.poll();
  continueVerify();
  if (session.pump(now)) picture.draw(session.output);
  verifyBtn.disabled = !!verifying || session.harness.frame === 0;
});
