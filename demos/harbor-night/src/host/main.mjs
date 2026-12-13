// @ts-check
// Browser entry: keyboard and gamepad into core's ReplaySession, the picture onto the
// canvas, and the replay and verify buttons. Everything generic comes from core and web.
import { InputMapper, ReplaySession } from '@rosie-engine/core';
import {
  ConsoleCanvas,
  STANDARD_AXES,
  STANDARD_GAMEPAD,
  bindInput,
  runFrameLoop,
} from '@rosie-engine/web';
import { HarborNight, Screen } from '../game.mjs';
import { DEFAULT_VIEW } from '../present/screen.mjs';
import { PAD } from '../sim/pad.mjs';
import { hardwarePanel } from './panel.mjs';
import { soundCard } from './sound.mjs';

const KEYS = PAD.bindings({
  ArrowUp: 'Up',
  KeyW: 'Up',
  ArrowDown: 'Down',
  KeyS: 'Down',
  ArrowLeft: 'Left',
  KeyA: 'Left',
  ArrowRight: 'Right',
  KeyD: 'Right',
  ShiftLeft: 'Crouch',
  ShiftRight: 'Crouch',
  KeyC: 'Crouch',
  Space: 'Action',
  KeyZ: 'Action',
  Enter: 'Start',
});
const PADS = PAD.bindings({
  'pad-up': 'Up',
  'pad-down': 'Down',
  'pad-left': 'Left',
  'pad-right': 'Right',
  'pad-x': 'Crouch',
  'pad-l': 'Crouch',
  'pad-a': 'Action',
  'pad-start': 'Start',
});

const $ = (/** @type {string} */ id) => /** @type {HTMLElement} */ (document.getElementById(id));
const canvas = /** @type {HTMLCanvasElement} */ ($('screen'));
const picture = new ConsoleCanvas(
  /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d')),
);
const status = $('status'),
  result = $('result');
const watchBtn = /** @type {HTMLButtonElement} */ ($('watch')),
  verifyBtn = /** @type {HTMLButtonElement} */ ($('verify'));

// Every screen (the live one and the replays') shares the hardware panel's switches.
const view = { ...DEFAULT_VIEW };
const newScreen = () => Object.assign(new Screen(), { view });

const mapper = new InputMapper({ ...KEYS, ...PADS });
const input = bindInput(mapper, {
  keys: Object.keys(KEYS),
  gamepad: STANDARD_GAMEPAD,
  axes: [STANDARD_AXES[0], STANDARD_AXES[1]], // left stick: analog walking speed
});

/** @type {ReplaySession<any, any, Screen, import('@rosie-engine/core').FrameInput>} */
const session = new ReplaySession({
  game: HarborNight,
  output: newScreen(),
  createOutput: newScreen,
  seed: 1,
  frameMs: 1000 / 60,
  readInput: () => mapper.sampleFrame(),
  idleInput: { held: 0 },
  isRunStart: (events) => events.some((e) => e.type === 'start'),
  isRunEnd: (events) => events.some((e) => e.type === 'exit'),
  endTail: 90,
});

session.onReplayEnd = (r) => {
  const n = (/** @type {number} */ x) => x.toLocaleString();
  result.textContent = `Replay finished: ${n(r.frames)} frames rebuilt from the input tape; ${n(r.matched)} of ${n(r.compared)} state hashes matched the live run.`;
  canvas.classList.remove('replaying');
  watchBtn.textContent = 'Watch last run';
  input.flush();
};
watchBtn.addEventListener('click', () => {
  if (session.replaying) return void session.stopReplay();
  if (!session.startReplay()) return;
  canvas.classList.add('replaying');
  watchBtn.textContent = 'Stop replay';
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
      ? `Re-simulated all ${v.frames.toLocaleString()} frames from the start: every state hash matches the live game.`
      : `Replay diverged at frame ${v.divergence}.`;
}

const panel = hardwarePanel(() => session.output),
  sound = soundCard();

let lastStatus = 0;
picture.draw(session.output);
runFrameLoop((now) => {
  input.poll();
  continueVerify();
  sound(now);
  panel(now);
  if (!session.pump(now)) return;
  picture.draw(session.output);
  const r = session.replaying;
  watchBtn.disabled = !r && !session.canWatch;
  verifyBtn.disabled = !!r || !!verifying || session.harness.frame === 0;
  if (now - lastStatus > 250 || r) {
    lastStatus = now;
    status.textContent = r
      ? `Replay · frame ${r.frame.toLocaleString()} · hash ${r.hash}`
      : `Frame ${session.harness.frame.toLocaleString()} · state hash ${session.lastHash ?? '—'}`;
  }
});
