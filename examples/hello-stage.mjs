// The smallest ROSIE game, run headless: a paddle and a bouncing ball on a render2d Stage.
// It plays 600 frames from scripted input, then shows the engine's two promises:
// the recorded tape replays to the same state hash on every frame, and a game that breaks
// the determinism rules (Math.random in step) is caught at the first frame it differs.
//
//   npm install && npx tsc -b && node examples/hello-stage.mjs
import { GameHarness, buttonSet, firstDivergence, replayHashes } from '@rosie-engine/core';
import { Stage, rgba } from '@rosie-engine/render2d';

const PAD = buttonSet({ Left: 1, Right: 2 });
const W = 160,
  H = 120;

// 1. The game: plain-data state, a pure step, and a presenter that draws the state.
const Hello = {
  init: (seed) => ({ px: 64, bx: 20 + (seed % 100), by: 20, vx: 2, vy: 2, hits: 0 }),
  step(s, input) {
    s.px = Math.max(0, Math.min(W - 32, s.px + 3 * PAD.axis(input, 'Left', 'Right')));
    s.bx += s.vx;
    s.by += s.vy;
    if (s.bx <= 0 || s.bx >= W - 4) s.vx = -s.vx;
    if (s.by <= 0) s.vy = -s.vy;
    const onPaddle = s.by >= H - 12 && s.bx + 4 > s.px && s.bx < s.px + 32;
    if (onPaddle && s.vy > 0) {
      s.vy = -s.vy;
      s.hits++;
      return [{ type: 'hit' }];
    }
    if (s.by >= H) Object.assign(s, { bx: W / 2, by: 20, vy: 2 });
    return [];
  },
  present(s, _events, stage) {
    stage.begin(rgba(16, 20, 40));
    for (let i = 0; i < s.hits && i < 20; i++) stage.rect(4 + i * 6, 4, 4, 4, rgba(255, 200, 80));
    stage.rect(s.bx, s.by, 4, 4, rgba(255, 255, 255));
    stage.rect(s.px, H - 8, 32, 4, rgba(80, 200, 255));
  },
  snapshot: (s) => ({ ...s }),
  restore: (d) => ({ ...d }),
};

// 2. Run it: the harness steps, presents and records every frame's input.
const h = new GameHarness(Hello, new Stage(W, H), 7);
const live = [];
for (let f = 0; f < 600; f++) {
  const target = h.state.bx - 14; // a simple autopilot chases the ball
  const held = h.state.px < target ? PAD.bit('Right') : h.state.px > target ? PAD.bit('Left') : 0;
  h.advance({ held });
  live.push(h.hash());
}
console.log(`played ${h.frame} frames, ${h.state.hits} hits, final state hash ${h.hash()}`);

// 3. Replay the tape from scratch: every frame's state hash must match the live run
//    (firstDivergence gives 0, or the first frame that differs, counted from 1).
const replayed = replayHashes(Hello, h.tape);
const diverged = firstDivergence(live, replayed);
console.log(
  `replayed the ${h.tape.inputs.length}-frame tape: ${diverged === 0 ? 'every frame identical' : `diverged at frame ${diverged}`}`,
);

// 4. A game that breaks the rules: the replay check finds the frame where it went wrong.
const Broken = {
  ...Hello,
  step(s, input) {
    if (s.hits === 3 && Math.random() < 0.5) s.vx = -s.vx; // not allowed in step
    return Hello.step(s, input);
  },
};
const b = new GameHarness(Broken, new Stage(W, H), 7);
const brokenLive = [];
for (let f = 0; f < 600; f++) {
  b.advance(h.inputAt(f));
  brokenLive.push(b.hash());
}
const at = firstDivergence(brokenLive, replayHashes(Broken, b.tape));
console.log(
  `with Math.random in step: ${at === 0 ? 'matched by luck' : `diverged at frame ${at}`}`,
);
