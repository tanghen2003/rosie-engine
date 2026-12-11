// Browser entry. Everything generic comes from @rosie-engine/web and core's ReplaySession;
// this file only wires Lumen Spire's controls, sounds and page elements to them.
import {
  FrameInput,
  InputMapper,
  ReplaySession,
  VerifyJob,
  decodeTape,
  encodeTape,
} from '@rosie-engine/core';
import { AudioSync, NES_PAD, NesConsole } from '@rosie-engine/nes';
import {
  ChipAudioSink,
  ConsoleCanvas,
  SaveSlots,
  STANDARD_GAMEPAD,
  bindInput,
  runFrameLoop,
} from '@rosie-engine/web';
import { GameEvent, LumenSpire, SYSTEM_PALETTE, State, prepareConsole } from '../index.js';
import { SFX, SONGS } from '../content/sound.js';
import { createInspector } from './inspector.js';

const KEYS = NES_PAD.bindings({
  ArrowLeft: 'Left',
  KeyA: 'Left',
  ArrowRight: 'Right',
  KeyD: 'Right',
  Space: 'A',
  KeyZ: 'A',
  KeyX: 'A',
  KeyK: 'A',
  ArrowUp: 'A',
  KeyW: 'A',
  Enter: 'Start',
});
const OTHER = NES_PAD.bindings({
  'touch-left': 'Left',
  'touch-right': 'Right',
  'touch-jump': 'A',
  'pad-left': 'Left',
  'pad-right': 'Right',
  'pad-a': 'A',
  'pad-b': 'A',
  'pad-start': 'Start',
});
const FALL_TAIL = 75; // frames of the fall animation included in a replay

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('screen');
const screen = new ConsoleCanvas(canvas.getContext('2d')!);
const status = $('status'),
  result = $('result');
const watchBtn = $<HTMLButtonElement>('watch'),
  verifyBtn = $<HTMLButtonElement>('verify'),
  muteBtn = $<HTMLButtonElement>('mute');

const sink = new ChipAudioSink({ songs: SONGS, sfx: SFX });
const toggleMute = () => {
  sink.setMuted(!sink.muted);
  muteBtn.textContent = sink.muted ? 'Sound off' : 'Sound on';
  muteBtn.setAttribute('aria-pressed', String(!sink.muted));
};
const mapper = new InputMapper({ ...KEYS, ...OTHER });
const input = bindInput(mapper, {
  keys: Object.keys(KEYS),
  touchButtons: document.querySelectorAll<HTMLElement>('[data-touch]'),
  gamepad: STANDARD_GAMEPAD,
  onGesture: () => sink.unlock(),
  onOtherKey: (code) => {
    if (code === 'KeyM') toggleMute();
    else if (code === 'KeyR') rewind();
    else if (code === 'F5') quickSave();
    else if (code === 'F9') quickLoad();
    else return false;
    return true;
  },
});

// ?render2d draws through render2d (NesConsole.drawTo into a Stage): the same pixels.
const RENDER_PATH = new URLSearchParams(location.search).has('render2d') ? 'render2d' : 'ppu';
const bareConsole = () => {
  const c = new NesConsole(SYSTEM_PALETTE, 'four');
  c.renderPath = RENDER_PATH;
  return c;
};
const newConsole = () => {
  const c = bareConsole();
  prepareConsole(c);
  return c;
};
const session = new ReplaySession<State, GameEvent, NesConsole, FrameInput>({
  game: LumenSpire,
  output: newConsole(),
  createOutput: bareConsole, // a replay restores the console snapshot
  seed: crypto.getRandomValues(new Uint32Array(1))[0]!,
  frameMs: 1000 / 60,
  readInput: () => mapper.sampleFrame(),
  idleInput: { held: 0 },
  isRunStart: (events) => events.some((e) => e.type === 'start'),
  isRunEnd: (events) => events.some((e) => e.type === 'fall'),
  endTail: FALL_TAIL,
  rewind: { every: 30, keep: 40 }, // a snapshot every half second, 20 seconds back
});

// R goes back two seconds; F5 / F9 keep and continue the whole session in this browser.
const REWIND_FRAMES = 120;
function rewind() {
  const n = session.rewind(REWIND_FRAMES);
  if (n) resetAudio();
  result.textContent = n
    ? `Rewound ${n} frames. Play on: the tape now records the new branch, and Verify still matches.`
    : 'Nothing to rewind here.';
  input.flush();
}
const slots = new SaveSlots<ReturnType<typeof session.saveState>>({ prefix: 'lumen-spire:' });
function quickSave() {
  result.textContent = slots.save('quick', session.saveState())
    ? `Saved frame ${session.harness.frame.toLocaleString()}. F9 continues from it.`
    : 'This page cannot keep saves (storage is off or full).';
}
function quickLoad() {
  const save = slots.load('quick');
  if (!save) return void (result.textContent = 'No quick save yet: press F5 first.');
  try {
    if (!session.loadState(save)) return;
    resetAudio();
    input.flush();
    result.textContent = `Continued from frame ${session.harness.frame.toLocaleString()}; its tape was re-simulated and matches.`;
  } catch (e) {
    result.textContent = `That save could not be loaded (${e instanceof Error ? e.message : String(e)}).`;
  }
}

let sync = new AudioSync(sink, 60);
const resetAudio = () => {
  sink.stopMusic();
  sink.stopSfx();
  sync = new AudioSync(sink, 60);
};
session.onReplayEnd = (r) => {
  const n = (x: number) => x.toLocaleString();
  result.textContent = r.compared
    ? `Replay finished: ${n(r.frames)} frames rebuilt from a snapshot and the input tape; ${n(r.matched)} of ${n(r.compared)} state hashes matched the live run.`
    : `Tape finished: ${n(r.frames)} frames re-simulated from its seed. Final state hash ${r.finalHash}.`;
  resetAudio();
  canvas.classList.remove('replaying');
  watchBtn.textContent = 'Watch last run';
  input.flush();
};
function replayStarted() {
  resetAudio();
  canvas.classList.add('replaying');
  watchBtn.textContent = 'Stop replay';
}

watchBtn.addEventListener('click', () => {
  sink.unlock();
  if (session.replaying) return void session.stopReplay();
  if (session.startReplay()) replayStarted();
});
document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((b) =>
  b.addEventListener('click', () => {
    session.replaySpeed = Number(b.dataset.speed);
    document
      .querySelectorAll('[data-speed]')
      .forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }),
);

// Tapes as files: the whole session's input, compact and versioned (encodeTape).
// Inside a Claude artifact, files go through its downloads capability (the viewer confirms);
// a page served anywhere else uses a plain download link.
type SaveFile = (filename: string, text: string) => Promise<void>;
type Downloads = { save(r: { filename: string; data: string }): Promise<unknown> };
const host = (globalThis as { claude?: { use(name: string): Promise<unknown> } }).claude;
const saveViaLink: SaveFile = async (filename, text) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
let saveFile: SaveFile | null = host ? null : saveViaLink;
const downloadBtn = $<HTMLButtonElement>('download');
if (host) {
  downloadBtn.disabled = true;
  void host
    .use('downloads')
    .then((d) => {
      if (!d) return;
      saveFile = async (filename, text) =>
        void (await (d as Downloads).save({ filename, data: text }));
      downloadBtn.disabled = false;
    })
    .catch(() => {});
}
downloadBtn.addEventListener('click', async () => {
  if (!saveFile) return;
  const tape = session.harness.tape;
  const text = JSON.stringify(encodeTape(tape));
  const raw = JSON.stringify(tape).length;
  try {
    await saveFile(`lumen-spire-${tape.seed.toString(16).padStart(8, '0')}.json`, text);
    result.textContent = `Saved ${tape.inputs.length.toLocaleString()} frames in ${(text.length / 1024).toFixed(1)} kB (${(raw / 1024).toFixed(1)} kB before encoding). Load it here, or send it to someone: their browser replays your run exactly.`;
  } catch (e) {
    const code = (e as { code?: string }).code;
    result.textContent =
      code === 'declined'
        ? 'Tape not saved.'
        : `The tape could not be saved here (${code ?? 'error'}).`;
  }
});
const tapeFile = $<HTMLInputElement>('tape-file');
$('load').addEventListener('click', () => tapeFile.click());
tapeFile.addEventListener('change', async () => {
  const file = tapeFile.files?.[0];
  tapeFile.value = '';
  if (!file) return;
  sink.unlock();
  try {
    const tape = decodeTape(JSON.parse(await file.text()));
    if (session.replaying) session.stopReplay();
    if (session.playTape(tape)) {
      replayStarted();
      result.textContent = `Playing ${tape.inputs.length.toLocaleString()} frames from seed ${tape.seed.toString(16).padStart(8, '0')}…`;
    }
  } catch (e) {
    result.textContent = `That file is not a tape this game can play (${e instanceof Error ? e.message : String(e)}).`;
  }
});

// Verification runs a few milliseconds per animation frame, so long sessions never freeze
// the page; frames played meanwhile are checked by the next press.
let verifying: VerifyJob | null = null;
verifyBtn.addEventListener('click', () => {
  verifying ??= session.startVerify();
});
const VERIFY_SLICE_MS = 4;
function continueVerify() {
  if (!verifying) return;
  const v = verifying.step(VERIFY_SLICE_MS);
  if (!v) {
    // Progress goes on the button, not the live region: a live region updated every frame
    // makes screen readers announce each update.
    verifyBtn.textContent = `Verifying… ${Math.floor((100 * verifying.checked) / verifying.frames)}%`;
    return;
  }
  verifyBtn.textContent = 'Verify determinism';
  verifying = null;
  result.textContent =
    v.divergence === 0
      ? `Re-simulated all ${v.frames.toLocaleString()} frames from seed ${v.seed.toString(16).padStart(8, '0')} (${Math.round(v.ms)} ms of work): every state hash matches the live game. Final hash ${v.finalHash ?? '—'}.`
      : `Replay diverged at frame ${v.divergence}.`;
}
muteBtn.addEventListener('click', () => {
  sink.unlock();
  toggleMute();
});

const inspector = createInspector($('inspector'), $<HTMLCanvasElement>('overlay'), {
  harness: () => session.activeHarness,
  output: () => session.output,
});

let lastStatus = 0;
screen.draw(session.output);
runFrameLoop((now) => {
  const t0 = performance.now();
  input.poll();
  continueVerify();
  if (!session.pump(now)) return;
  inspector.prepare();
  screen.draw(session.output);
  try {
    sync.apply(session.output.apu);
  } catch (e) {
    console.warn('audio', e); // sound must never stop the game
  }
  const r = session.replaying;
  watchBtn.disabled = !r && !session.canWatch;
  verifyBtn.disabled = !!r || !!verifying || session.harness.frame === 0;
  if (now - lastStatus > 250 || r) {
    lastStatus = now;
    status.textContent = r
      ? `Replay · frame ${r.frame.toLocaleString()} · hash ${r.hash}`
      : `Frame ${session.harness.frame.toLocaleString()} · state hash ${session.lastHash ?? '—'}`;
  }
  inspector.update(now, performance.now() - t0);
});
