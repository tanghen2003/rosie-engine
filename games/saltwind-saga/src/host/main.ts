// Browser entry: wires Saltwind Saga's controls, music and page to @rosie-engine/web and
// core's ReplaySession. Everything generic comes from the engine.
import {
  AudioSync,
  FrameInput,
  InputMapper,
  ReplaySession,
  VerifyJob,
  decodeTape,
} from '@rosie-engine/core';
import { LAYER, SNES_GAMEPAD, SNES_PAD, SnesConsole } from '@rosie-engine/snes';
import {
  ChipAudioSink,
  ConsoleCanvas,
  DebugOverlay,
  STANDARD_GAMEPAD,
  bindInput,
  pictureWidthFor,
  runFrameLoop,
} from '@rosie-engine/web';
import { GameEvent, MAX_WIDTH, SaltwindSaga, State, prepareConsole } from '../index.js';
import { SFX, SONGS } from '../content/sound.js';

const KEYS = SNES_PAD.bindings({
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  KeyW: 'Up',
  KeyS: 'Down',
  KeyA: 'Left',
  KeyD: 'Right',
  KeyZ: 'A',
  Space: 'A',
  KeyX: 'B',
  ShiftLeft: 'B',
  KeyC: 'X',
  Enter: 'Start',
  Escape: 'X',
});
const TOUCH = SNES_PAD.bindings({
  'touch-up': 'Up',
  'touch-down': 'Down',
  'touch-left': 'Left',
  'touch-right': 'Right',
  'touch-a': 'A',
  'touch-b': 'B',
  'touch-x': 'X',
  'touch-start': 'Start',
});

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('screen');
const screen = new ConsoleCanvas(canvas.getContext('2d')!);
const status = $('status'),
  result = $('result');
const verifyBtn = $<HTMLButtonElement>('verify'),
  watchBtn = $<HTMLButtonElement>('watch'),
  muteBtn = $<HTMLButtonElement>('mute');

// A short low-passed echo, as SNES games often had on their music.
const sink = new ChipAudioSink({
  songs: SONGS,
  sfx: SFX,
  volume: 0.45,
  echo: { delay: 0.18, feedback: 0.3, mix: 0.22, lowpass: 2800 },
});
const toggleMute = () => {
  sink.setMuted(!sink.muted);
  muteBtn.textContent = sink.muted ? 'Sound off' : 'Sound on';
  muteBtn.setAttribute('aria-pressed', String(!sink.muted));
};
const mapper = new InputMapper({ ...KEYS, ...TOUCH, ...SNES_GAMEPAD });
const input = bindInput(mapper, {
  keys: Object.keys(KEYS),
  touchButtons: document.querySelectorAll<HTMLElement>('[data-touch]'),
  gamepad: STANDARD_GAMEPAD,
  onGesture: () => sink.unlock(),
  onOtherKey: (code) => code === 'KeyM' && (toggleMute(), true),
});

// ?render2d draws through render2d (SnesConsole.drawTo into a Stage): the same pixels.
const RENDER_PATH = new URLSearchParams(location.search).has('render2d') ? 'render2d' : 'ppu';

// Picture width: "wide" fits the window's shape (256 to MAX_WIDTH at 224 high), "snes" is
// the console's own 256. A console's size is fixed, so switching starts a new session.
type PictureMode = 'wide' | 'snes';
let pictureMode: PictureMode = 'wide';
const pictureWidth = () =>
  pictureMode === 'snes'
    ? 256
    : pictureWidthFor(innerWidth, innerHeight, 224, { min: 256, max: MAX_WIDTH });

const newSession = (width: number) => {
  const newConsole = () => {
    const c = new SnesConsole({ width });
    c.renderPath = RENDER_PATH;
    prepareConsole(c);
    return c;
  };
  const s = new ReplaySession<State, GameEvent, SnesConsole, FrameInput>({
    game: SaltwindSaga,
    output: newConsole(),
    createOutput: newConsole,
    seed: crypto.getRandomValues(new Uint32Array(1))[0]!,
    frameMs: 1000 / 60,
    readInput: () => mapper.sampleFrame(),
    idleInput: { held: 0 },
    // "Watch last battle" replays from the moment a battle began to a second after it ended.
    isRunStart: (events) => events.some((e) => e.type === 'battle' && e.begins),
    isRunEnd: (events) => events.some((e) => e.type === 'battle' && !e.begins),
    endTail: 60,
  });
  s.onReplayEnd = onReplayEnd;
  canvas.width = width;
  canvas.height = 224;
  document.body.style.setProperty('--pic-w', String(width));
  document.body.classList.toggle('wide', width > 256);
  return s;
};

let sync = new AudioSync(sink, 60);
const resetAudio = () => {
  sink.stopMusic();
  sink.stopSfx();
  sync = new AudioSync(sink, 60);
};
function onReplayEnd(r: { frames: number; matched: number; compared: number }) {
  result.textContent = `Replay finished: ${r.frames.toLocaleString()} frames rebuilt from a snapshot and the input tape; ${r.matched.toLocaleString()} of ${r.compared.toLocaleString()} state hashes matched.`;
  resetAudio();
  canvas.classList.remove('replaying');
  watchBtn.textContent = 'Watch last battle';
  input.flush();
}
let session = newSession(pictureWidth());

const picButtons: [PictureMode, HTMLButtonElement][] = [
  ['wide', $<HTMLButtonElement>('pic-wide')],
  ['snes', $<HTMLButtonElement>('pic-snes')],
];
for (const [mode, btn] of picButtons)
  btn.addEventListener('click', () => {
    if (mode === pictureMode) return;
    pictureMode = mode;
    for (const [m, b] of picButtons) b.setAttribute('aria-pressed', String(m === mode));
    if (session.replaying) session.stopReplay();
    verifying = null;
    verifyBtn.textContent = 'Verify determinism';
    resetAudio();
    session = newSession(pictureWidth());
    result.textContent = `New game on a ${session.output.width}x224 picture.`;
    screen.draw(session.output);
    canvas.focus();
  });
watchBtn.addEventListener('click', () => {
  sink.unlock();
  if (session.replaying) return void session.stopReplay();
  if (session.startReplay()) {
    resetAudio();
    canvas.classList.add('replaying');
    watchBtn.textContent = 'Stop replay';
  }
});

let verifying: VerifyJob | null = null;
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
      ? `Re-simulated all ${v.frames.toLocaleString()} frames from the seed in ${Math.round(v.ms)} ms: every state hash matches. Final hash ${v.finalHash ?? '—'}.`
      : `Replay diverged at frame ${v.divergence}.`;
}
muteBtn.addEventListener('click', () => {
  sink.unlock();
  toggleMute();
});

// Layer switches: the renderer can leave layers out, which shows how a frame is built.
const LAYER_IDS: [string, number][] = [
  ['layer-bg1', LAYER.BG1],
  ['layer-bg2', LAYER.BG2],
  ['layer-bg3', LAYER.BG3],
  ['layer-obj', LAYER.OBJ],
];
let hidden = 0;
for (const [id, bit] of LAYER_IDS)
  $<HTMLInputElement>(id).addEventListener('change', (e) => {
    hidden = (e.target as HTMLInputElement).checked ? hidden & ~bit : hidden | bit;
  });

// ` shows the engine's debug panel; a tape file dropped on the page plays (its start
// must use this picture width's session: tapes keep only input).
const overlay = new DebugOverlay({
  session: () => session,
  extra: () => [`scene ${session.activeHarness.state.scene}`],
  onTapeDrop: (text, name) => {
    try {
      const tape = decodeTape(JSON.parse(text));
      if (session.replaying) session.stopReplay();
      if (session.playTape(tape)) {
        resetAudio();
        canvas.classList.add('replaying');
        watchBtn.textContent = 'Stop replay';
        result.textContent = `Playing ${name}: ${tape.inputs.length.toLocaleString()} frames.`;
      }
    } catch (e) {
      result.textContent = `${name} is not a tape (${e instanceof Error ? e.message : String(e)}).`;
    }
  },
});

let lastStatus = 0;
screen.draw(session.output);
runFrameLoop((now) => {
  const t0 = performance.now();
  input.poll();
  continueVerify();
  if (!session.pump(now)) return;
  session.output.renderOptions = { hideLayers: hidden };
  screen.draw(session.output);
  try {
    sync.apply(session.output.audio);
  } catch (e) {
    console.warn('audio', e);
  }
  const r = session.replaying;
  watchBtn.disabled = !r && !session.canWatch;
  verifyBtn.disabled = !!r || !!verifying || session.harness.frame === 0;
  if (now - lastStatus > 250 || r) {
    lastStatus = now;
    const p = session.output.ppu;
    status.textContent = r
      ? `Replay · frame ${r.frame.toLocaleString()} · hash ${r.hash}`
      : `Frame ${session.harness.frame.toLocaleString()} · mode ${p.mode} · ${p.hdma.length} HDMA writes · state hash ${session.lastHash ?? '—'}`;
  }
  overlay.frame(now, performance.now() - t0);
});
