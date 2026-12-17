# `@rosie-engine/core`: game loop, input, replay and verification

The heart of the engine, with no hardware or platform in it. A game is a pure `step` function over
plain-data state plus a `present` function that draws it; `core` runs it at a fixed step, records
each frame's input as a compact tape, hashes the state every frame, and can prove that a session
replays to the same hashes. Replays, rewind, save states, golden-tape regression tests and rollback
netplay are all built on that.

Part of [ROSIE](https://github.com/tanghen2003/rosie-engine), a TypeScript engine for browser games
that replay exactly, frame for frame. [Play the games and
demos](https://tanghen2003.github.io/rosie-engine/) in a browser.

**Status:** Primary tier, mostly stable. Experimental: `RollbackSession`, `Animation`, `LruCache`,
`MusicLoop`, `SoundArbiter`, `MaskedTileLookup`, `world2d`. ROSIE is 0.x: a minor version may change
an API, and the [CHANGELOG](https://github.com/tanghen2003/rosie-engine/blob/main/CHANGELOG.md) says
how. It is developed in spare time.

## Install

```sh
npm install @rosie-engine/core
```

ES modules with TypeScript types, for browsers and Node 20 or later. No runtime dependencies outside
the engine.

## Entry points

- `@rosie-engine/core`: the game loop (`GameHarness`, `RealtimeDriver`), replay and verification
  (`ReplaySession`, `TapeFile`, `StateHash`), rollback netplay (`RollbackSession`), input
  (`FrameInput`, `InputMapper`, `buttonSet`) and data structures.
- `@rosie-engine/core/retro`: helpers for retro hardware: `ScrollCamera`, `MaskedTileLookup`,
  `SoundArbiter`.
- `@rosie-engine/core/world2d`: collision, platform bodies and cameras for 2D games.
- `@rosie-engine/core/lint`: `DETERMINISM_RULES`, an ESLint preset that rejects `Math.random`,
  clocks and the `Math` functions engines may compute differently.

## Example

A whole game, run headless: a paddle and a ball on a render2d `Stage`, then a check that the
recorded tape replays to the same state hash on every frame.

```js
import { GameHarness, buttonSet, firstDivergence, replayHashes } from '@rosie-engine/core';
import { Stage, rgba } from '@rosie-engine/render2d';

const PAD = buttonSet({ Left: 1, Right: 2 });

const Paddle = {
  // Plain-data state from a seed.
  init: (seed) => ({ px: 64, bx: 20 + (seed % 100), by: 20, vx: 2, vy: 2 }),
  // One frame of rules: no clock, no DOM, no Math.random.
  step(s, input) {
    s.px = Math.max(0, Math.min(128, s.px + 3 * PAD.axis(input, 'Left', 'Right')));
    s.bx += s.vx;
    s.by += s.vy;
    if (s.bx <= 0 || s.bx >= 156) s.vx = -s.vx;
    if (s.by <= 0 || (s.by >= 108 && s.bx + 4 > s.px && s.bx < s.px + 32)) s.vy = -s.vy;
    if (s.by >= 120) Object.assign(s, { bx: 80, by: 20, vy: 2 });
    return [];
  },
  // State to picture; reads the state only.
  present(s, _events, stage) {
    stage.begin(rgba(16, 20, 40));
    stage.rect(s.bx, s.by, 4, 4, rgba(255, 255, 255));
    stage.rect(s.px, 112, 32, 4, rgba(80, 200, 255));
  },
  snapshot: (s) => ({ ...s }),
  restore: (d) => ({ ...d }),
};

const h = new GameHarness(Paddle, new Stage(160, 120), 7);
const live = [];
for (let f = 0; f < 600; f++) {
  h.advance({ held: f % 120 < 60 ? PAD.bit('Left') : PAD.bit('Right') });
  live.push(h.hash());
}
// Re-simulate the recorded tape and compare every frame's state hash.
console.log(firstDivergence(live, replayHashes(Paddle, h.tape))); // 0: identical
```

A longer version of this game, with the output it prints, is
[`examples/hello-stage.mjs`](https://github.com/tanghen2003/rosie-engine/blob/main/examples/hello-stage.mjs).

A game draws through one of the outputs: `@rosie-engine/render2d` (a free 2D picture),
`@rosie-engine/nes`, `@rosie-engine/snes`, `@rosie-engine/poly` or `@rosie-engine/quad`. In a
browser, `@rosie-engine/web` provides the input, canvas and sound.

## Documentation

- [Reference](https://github.com/tanghen2003/rosie-engine/blob/main/docs/packages/core.md): every
  module, what it models and what it leaves out.
- [The ROSIE README](https://github.com/tanghen2003/rosie-engine#readme): how a game is built,
  replay and verification, the other packages.
- [API report](https://github.com/tanghen2003/rosie-engine/blob/main/api): every export with its
  stability label.

## License

MIT
