// Browser entry: wires Glowmoth Hollow's controls and page to @rosie-engine/web and core's
// ReplaySession. Everything generic comes from the engine.
import { FrameInput, InputMapper, ReplaySession, VerifyJob } from '@rosie-engine/core';
import { Stage, StageGl, checkOnly, styleReport } from '@rosie-engine/render2d';
import { STYLE_NES, STYLE_NES_LOOSE } from '@rosie-engine/nes/render2d';
import {
  ConsoleCanvas,
  DebugOverlay,
  STANDARD_GAMEPAD,
  bindInput,
  runFrameLoop,
} from '@rosie-engine/web';
import { GameEvent, GlowmothHollow, PAD, State, clock } from '../index.js';

const KEYS = PAD.bindings({
  ArrowLeft: 'Left',
  KeyA: 'Left',
  ArrowRight: 'Right',
  KeyD: 'Right',
  Space: 'A',
  KeyZ: 'A',
  KeyX: 'A',
  ArrowUp: 'A',
  KeyW: 'A',
  Enter: 'Start',
});
const OTHER = PAD.bindings({
  'touch-left': 'Left',
  'touch-right': 'Right',
  'touch-jump': 'A',
  'touch-start': 'Start',
  'pad-left': 'Left',
  'pad-right': 'Right',
  'pad-a': 'A',
  'pad-b': 'A',
  'pad-start': 'Start',
});

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('screen');
// ?gl draws with WebGL (StageGl) instead of the software renderer. The game and its replays
// are the same either way; a canvas keeps the kind of context it was first given, so the
// choice is made once, when the page loads.
const wantGl = new URLSearchParams(location.search).has('gl');
const gl = wantGl ? StageGl.create(canvas) : null;
const soft = gl ? null : new ConsoleCanvas(canvas.getContext('2d')!);
const show = (stage: Stage) => (gl ? gl.draw(stage) : soft!.draw(stage));
$('backend').innerHTML = gl
  ? 'Now drawn with <b>WebGL</b>. <a href="?">Use the software renderer</a>.'
  : `${wantGl ? 'This browser has no WebGL2, so it is drawn in software.' : 'Now drawn in software.'} <a href="?gl">Try WebGL</a>.`;
const status = $('status'),
  result = $('result');
const verifyBtn = $<HTMLButtonElement>('verify'),
  rewindBtn = $<HTMLButtonElement>('rewind');

const mapper = new InputMapper({ ...KEYS, ...OTHER });
const input = bindInput(mapper, {
  keys: Object.keys(KEYS),
  touchButtons: document.querySelectorAll<HTMLElement>('[data-touch]'),
  gamepad: STANDARD_GAMEPAD,
  onOtherKey: (code) => code === 'KeyR' && (rewind(), true),
});

const newStage = () => new Stage(256, 240, STYLE_NES_LOOSE);
const session = new ReplaySession<State, GameEvent, Stage, FrameInput>({
  game: GlowmothHollow,
  output: newStage(),
  createOutput: newStage,
  seed: 0,
  frameMs: 1000 / 60,
  readInput: () => mapper.sampleFrame(),
  idleInput: { held: 0 },
  rewind: { every: 30, keep: 40 },
});

function rewind() {
  const n = session.rewind(180);
  result.textContent = n
    ? `Rewound ${n} frames (${(n / 60).toFixed(1)} s). Play on from here.`
    : 'Nothing to rewind yet.';
  input.flush();
}
rewindBtn.addEventListener('click', rewind);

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
      ? `Re-simulated all ${v.frames.toLocaleString()} frames in ${Math.round(v.ms)} ms: every state hash matches.`
      : `Replay diverged at frame ${v.divergence}.`;
}

// The debug panel (`) shows what strict NES rules would say about this frame.
const strict = new Stage(256, 240, checkOnly(STYLE_NES));
const overlay = new DebugOverlay({
  session: () => session,
  extra: () => {
    const s = session.activeHarness.state;
    GlowmothHollow.present(s, [], strict);
    const lines = styleReport(strict.violations);
    return [
      `scene ${s.scene} · camera ${s.camera.x}`,
      ...(lines.length ? lines : ['strict NES: no objections']),
    ];
  },
});

let lastStatus = 0;
show(session.output);
runFrameLoop((now) => {
  const t0 = performance.now();
  input.poll();
  continueVerify();
  if (!session.pump(now)) return;
  show(session.output);
  verifyBtn.disabled = !!verifying || session.harness.frame === 0;
  if (now - lastStatus > 250) {
    lastStatus = now;
    const s = session.harness.state;
    status.textContent = `Frame ${session.harness.frame.toLocaleString()} · seeds ${s.taken}/${s.seeds.length} · ${clock(s.time)} · state hash ${session.lastHash ?? '—'}`;
  }
  overlay.frame(now, performance.now() - t0);
});
