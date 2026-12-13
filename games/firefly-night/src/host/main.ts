// Browser entry. Everything generic comes from @rosie-engine/web and core's ReplaySession;
// this file only wires Firefly Night's controls, sounds and page elements to them.
import { AudioSink, FrameInput, InputMapper, ReplaySession, VerifyJob } from '@rosie-engine/core';
import { AudioSync, NES_PAD, NesConsole } from '@rosie-engine/nes';
import { NesApuPcm, NesApuSynth } from '@rosie-engine/nes/apu';
import {
  ChipAudioSink,
  ConsoleCanvas,
  PcmStreamSink,
  STANDARD_GAMEPAD,
  bindInput,
  runFrameLoop,
} from '@rosie-engine/web';
import {
  FireflyNight,
  GameEvent,
  SYSTEM_PALETTE,
  State,
  prepareConsole,
  synthBank,
} from '../index.js';
import { SFX, SONGS } from '../content/sound.js';
import { createPanel } from './panel.js';
import { createSoundPanel } from './sound-panel.js';
import { createAttributeOverlay } from './attribute-overlay.js';
import { createScrollPanel } from './scroll-panel.js';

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
const END_TAIL = 60; // frames of the result screen included in a replay
// Frames per second of the game loop, its AudioSync and the synth's PcmStreamSink, which
// must agree (the sink turns AudioSync's seconds back into frames).
const FPS = 60;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('screen');
const screen = new ConsoleCanvas(canvas.getContext('2d')!);
const status = $('status'),
  result = $('result');
const watchBtn = $<HTMLButtonElement>('watch'),
  verifyBtn = $<HTMLButtonElement>('verify'),
  muteBtn = $<HTMLButtonElement>('mute');

// Two ways to play the same sound commands: Web Audio voices (the default), or the sound
// chip's waveforms synthesized as PCM (made when first switched on).
const chip = new ChipAudioSink({ songs: SONGS, sfx: SFX });
let synth: PcmStreamSink | null = null;
let sink: AudioSink & { unlock(): void } = chip;
let muted = false;
const synthToggle = $<HTMLInputElement>('hw-synth');
const applyMute = () => {
  chip.setMuted(muted);
  if (synth) synth.volume = muted ? 0 : 0.5;
};
const toggleMute = () => {
  muted = !muted;
  applyMute();
  muteBtn.textContent = muted ? 'Sound off' : 'Sound on';
  muteBtn.setAttribute('aria-pressed', String(!muted));
};
const mapper = new InputMapper({ ...KEYS, ...OTHER });
const input = bindInput(mapper, {
  keys: Object.keys(KEYS),
  touchButtons: document.querySelectorAll<HTMLElement>('[data-touch]'),
  gamepad: STANDARD_GAMEPAD,
  onGesture: () => sink.unlock(),
  onOtherKey: (code) => {
    if (code !== 'KeyM') return false;
    toggleMute();
    return true;
  },
});

const bareConsole = () => new NesConsole(SYSTEM_PALETTE);
const newConsole = () => {
  const c = bareConsole();
  prepareConsole(c);
  return c;
};
const session = new ReplaySession<State, GameEvent, NesConsole, FrameInput>({
  game: FireflyNight,
  output: newConsole(),
  createOutput: bareConsole, // a replay restores the console snapshot
  seed: crypto.getRandomValues(new Uint32Array(1))[0]!,
  frameMs: 1000 / FPS,
  readInput: () => mapper.sampleFrame(),
  idleInput: { held: 0 },
  isRunStart: (events) => events.some((e) => e.type === 'start'),
  isRunEnd: (events) => events.some((e) => e.type === 'end'),
  endTail: END_TAIL,
});

let sync = new AudioSync(sink, FPS);
const resetAudio = () => {
  sink.stopSfx();
  sync = new AudioSync(sink, FPS);
};
// Switches sink: the old one stops, the new one picks the music up at the same frame.
synthToggle.addEventListener('change', () => {
  sink.stopMusic();
  sink.stopSfx();
  synth ??= new PcmStreamSink(new NesApuPcm(new NesApuSynth(synthBank())), { fps: FPS });
  sink = synthToggle.checked ? synth : chip;
  applyMute();
  sink.unlock();
  sync = new AudioSync(sink, FPS);
});
session.onReplayEnd = (r) => {
  const n = (x: number) => x.toLocaleString();
  result.textContent = `Replay finished: ${n(r.frames)} frames rebuilt from the input tape; ${n(r.matched)} of ${n(r.compared)} state hashes matched the live night.`;
  resetAudio();
  canvas.classList.remove('replaying');
  watchBtn.textContent = 'Watch last night';
  input.flush();
};
watchBtn.addEventListener('click', () => {
  sink.unlock();
  if (session.replaying) return void session.stopReplay();
  if (!session.startReplay()) return;
  resetAudio();
  canvas.classList.add('replaying');
  watchBtn.textContent = 'Stop replay';
});

// Verification runs a few milliseconds per animation frame, so the page never freezes.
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
      ? `Re-simulated all ${v.frames.toLocaleString()} frames from the seed: every state hash matches the live game.`
      : `Replay diverged at frame ${v.divergence}.`;
}
muteBtn.addEventListener('click', () => {
  sink.unlock();
  toggleMute();
});

const panel = createPanel(
  {
    chart: $<HTMLCanvasElement>('lines'),
    stats: $('hw-stats'),
    limit: $<HTMLInputElement>('hw-limit'),
    flicker: document.querySelectorAll<HTMLInputElement>('input[name=flicker]'),
    cpu: $<HTMLCanvasElement>('hw-cpu'),
    cpuStats: $('hw-cpu-stats'),
    slowdown: $<HTMLInputElement>('hw-slowdown'),
  },
  (name) => mapper.command(name),
);

const soundPanel = createSoundPanel({
  channels: $('hw-channels'),
  log: $('hw-sfx-log'),
  totals: $('hw-sfx-totals'),
});

const attributes = createAttributeOverlay(
  $<HTMLCanvasElement>('attr-grid'),
  $<HTMLInputElement>('hw-attr'),
);

const scrolling = createScrollPanel(
  {
    rows: $('hw-rows'),
    overscan: $<HTMLInputElement>('hw-overscan'),
    screen: document.querySelector<HTMLElement>('.window')!,
    vram: document.querySelectorAll<HTMLInputElement>('input[name=vram]'),
    look: $<HTMLInputElement>('hw-look'),
  },
  (name) => mapper.command(name),
);

let lastStatus = 0;
screen.draw(session.output);
runFrameLoop((now) => {
  input.poll();
  continueVerify();
  if (!session.pump(now)) return;
  screen.draw(session.output);
  try {
    sync.apply(session.output.apu);
  } catch (e) {
    console.warn('audio', e); // sound must never stop the game
  }
  panel.update(now, session.activeHarness.state, session.output);
  soundPanel.update(session.output.apu);
  attributes.update(session.output.ppu, session.activeHarness.state);
  scrolling.update(session.activeHarness.state);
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
