// @ts-check
// Browser entry: keyboard and gamepad into core's ReplaySession, the picture onto the
// canvas, the sound to Web Audio, and the replay and verify buttons. Everything generic comes
// from core and web.
import { InputMapper, ReplaySession } from '@rosie-engine/core';
import {
  ConsoleCanvas,
  PcmStreamSink,
  STANDARD_AXES,
  STANDARD_GAMEPAD,
  bindInput,
  runFrameLoop,
} from '@rosie-engine/web';
import { SoundPcmSource } from '@rosie-engine/quad/audio';
import { SaffronRun, Screen } from '../game.mjs';
import { DEFAULT_VIEW } from '../present/screen.mjs';
import { PAD } from '../sim/pad.mjs';
import { hardwarePanel } from './panel.mjs';

const KEYS = PAD.bindings({
  ArrowUp: 'Up',
  KeyW: 'Up',
  ArrowDown: 'Down',
  KeyS: 'Down',
  ArrowLeft: 'Left',
  KeyA: 'Left',
  ArrowRight: 'Right',
  KeyD: 'Right',
  KeyZ: 'Go',
  KeyJ: 'Go',
  KeyX: 'Wind',
  KeyK: 'Wind',
  Space: 'Wind',
  Enter: 'Start',
});
const PADS = PAD.bindings({
  'pad-up': 'Up',
  'pad-down': 'Down',
  'pad-left': 'Left',
  'pad-right': 'Right',
  'pad-a': 'Go',
  'pad-r': 'Go',
  'pad-x': 'Wind',
  'pad-b': 'Wind',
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

// Every screen (the live one and the replays') shares the hardware panel's switches. They keep
// their pictures, so that going back to the live game after a replay shows it at once.
const view = { ...DEFAULT_VIEW };
/** @type {SoundPcmSource | null} */
let source = null;
// Whichever screen draws a frame is the one that is heard.
const newScreen = () =>
  Object.assign(new Screen({ keepPictures: true }), {
    view,
    onSound: (/** @type {import('@rosie-engine/quad/audio').QuadSound} */ s) => source?.hear(s),
  });
const firstScreen = newScreen();
source = new SoundPcmSource(firstScreen.sound, 4);
const VOLUME = 0.7;
const sink = new PcmStreamSink(source, { fps: 60, chunkSeconds: 0.045, volume: VOLUME });
// Browsers let a page sound only after a key or a click.
for (const type of ['keydown', 'pointerdown'])
  window.addEventListener(type, () => sink.unlock(), { capture: true });
const soundBtn = /** @type {HTMLButtonElement} */ ($('sound'));
soundBtn.addEventListener('click', () => {
  const on = sink.volume === 0;
  sink.volume = on ? VOLUME : 0;
  soundBtn.textContent = on ? 'Sound: on' : 'Sound: off';
  soundBtn.setAttribute('aria-pressed', String(on));
});

const mapper = new InputMapper({ ...KEYS, ...PADS });
const input = bindInput(mapper, {
  keys: Object.keys(KEYS),
  gamepad: STANDARD_GAMEPAD,
  axes: [STANDARD_AXES[0]], // left stick: steering
});

/** @type {ReplaySession<any, any, Screen, import('@rosie-engine/core').FrameInput>} */
const session = new ReplaySession({
  game: SaffronRun,
  output: firstScreen,
  createOutput: newScreen,
  seed: 1,
  frameMs: 1000 / 60,
  readInput: () => mapper.sampleFrame(),
  idleInput: { held: 0 },
  isRunStart: (events) => events.some((e) => e.type === 'start'),
  isRunEnd: (events) => events.some((e) => e.type === 'end'),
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

const panel = hardwarePanel(() => session.output);

let lastStatus = 0;
picture.draw(session.output);
runFrameLoop((now) => {
  input.poll();
  continueVerify();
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
