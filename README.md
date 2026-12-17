<p align="center"><img src="docs/assets/logo.svg" alt="ROSIE: deterministic retro engine" width="458"></p>

<p align="center">
  <b>Retro Online Sprite Interactive Engine</b><br>
  A TypeScript engine for browser games that replay exactly, frame for frame, on any machine.
</p>

<p align="center">
  <a href="https://github.com/tanghen2003/rosie-engine/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/tanghen2003/rosie-engine/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="version 0.18.0" src="https://img.shields.io/badge/version-0.18.0-e0405a">
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-3178c6">
  <img alt="Node 20 or later" src="https://img.shields.io/badge/node-%E2%89%A520-5fa04e">
  <img alt="no runtime dependencies" src="https://img.shields.io/badge/runtime%20dependencies-0-8a8a99">
  <img alt="coverage about 99% of lines" src="https://img.shields.io/badge/coverage-~99%25%20lines-2e7d3a">
  <img alt="MIT licence" src="https://img.shields.io/badge/licence-MIT-8a8a99">
</p>

A game on ROSIE is a pure `step` function plus a `present` function that draws the state on
an output: a virtual **NES**, a virtual **SNES**, a free 2D **Stage** (`render2d`), or one of
two 32-bit console styles: 3D in triangles (`poly`), or quads over background planes
(`quad`). The engine runs it in real time, records every frame's input, and can prove that a
session replays to the same state hash on every frame. That one guarantee gives you replays,
rewind, save states, golden-tape regression tests and rollback netplay.

> **Status: 0.x, experimental.** The packages are not on npm; use them from this repository
> ([how](#using-it-in-another-repository)). Minor versions may change the API;
> [Stability](#stability) says which parts are settled.

|                            [Lumen Spire](games/lumen-spire)                            |                            [Saltwind Saga](games/saltwind-saga)                            |                            [Glowmoth Hollow](games/glowmoth-hollow)                            |                                               [Firefly Night](games/firefly-night)                                               |
| :------------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------------: | :--------------------------------------------------------------------------------------------: | :------------------------------------------------------------------------------------------------------------------------------: |
| <img src="docs/media/lumen-spire-play.png" alt="Lumen Spire being played" width="256"> | <img src="docs/media/saltwind-saga-play.png" alt="Saltwind Saga being played" width="256"> | <img src="docs/media/glowmoth-hollow-play.png" alt="Glowmoth Hollow being played" width="256"> | <img src="docs/media/firefly-night-play.png" alt="Firefly Night at dawn: fireflies take turns on crowded scanlines" width="256"> |
|                     Virtual NES: one-way ledges, a rising darkness                     |                   Virtual SNES: Mode 7 title, towns, speed-gauge battles                   |                render2d with `STYLE_NES_LOOSE`: parallax, a camera, checkpoints                |                                Virtual NES with its limits on: flicker, slowdown, palette blocks                                 |

Every picture above was rendered headless in Node from a bot's recorded input
(`npm run media`), so it is the same on every run. The four games are original and ship
with the repository as working examples.

## Why ROSIE

- **Deterministic by construction.** Sim code uses integer maths, seeded generators and
  fixed-point trigonometry; an ESLint preset (`DETERMINISM_RULES`) rejects `Math.random`,
  clocks and the `Math` functions browsers may approximate differently.
- **Replay as a feature, not a bolt-on.** `ReplaySession` records a compact tape (about 13
  bytes a frame with hashes), verifies it in the background, rewinds, saves and loads states.
  `RollbackSession` runs 2-8 player rollback netplay on the same rules.
- **Five outputs, one game model.** Virtual NES and SNES consoles model the hardware's
  limits (tiles, palettes, sprites per line, scroll splits, Mode 7, colour math, HDMA);
  `render2d` draws any picture up to 1280x720, with optional console style rules; `poly` draws
  3D with integer maths and an ordering table; `quad` stretches whole textures over four
  corners, among scrolling and rotating planes.
- **Pixel-exact translations.** The render2d translations of the console pictures match the
  console renderers pixel for pixel, checked over random video states and golden tapes (one
  SNES exception: [mosaic with mid-block HDMA](#rosie-enginerender2d-general-2d-renderer-experimental)).
  This compares ROSIE's own renderers with each other. The console
  models are not checked against a real console or an emulator.
- **Tested like a library.** Plain Node test suites, about 99% line coverage, generated API
  reports checked on every run, and golden tapes of thousands of frames per example game.
- **Small.** No runtime dependencies. Packed sizes: core 49 kB, nes 68 kB, snes 69 kB, web
  14 kB, render2d 60 kB, poly 81 kB, quad 48 kB. Lumen Spire, a complete NES-style game, is one 96 kB
  HTML page.

## Quick start

Node 20 or later.

```sh
git clone https://github.com/tanghen2003/rosie-engine.git
cd rosie-engine
npm install                     # links the workspace packages
npx tsc -b                      # builds every package and game into dist/
node examples/hello-stage.mjs   # the smallest game, run headless (below)
npm run build:glowmoth          # a playable game → games/glowmoth-hollow/dist-web/index.html
```

Each `build:*` script writes one self-contained HTML page: open it in a browser and play.
Each page has a **Verify determinism** button that re-simulates the whole session and
compares every state hash; Lumen Spire and Glowmoth Hollow can also rewind.

## Your first game

[`examples/hello-stage.mjs`](examples/hello-stage.mjs) is a whole game, a paddle and a ball
on a render2d `Stage`:

```js
import { GameHarness, buttonSet, firstDivergence, replayHashes } from '@rosie-engine/core';
import { Stage, rgba } from '@rosie-engine/render2d';

const PAD = buttonSet({ Left: 1, Right: 2 });
const W = 160,
  H = 120;

const Hello = {
  // Plain-data state from a seed.
  init: (seed) => ({ px: 64, bx: 20 + (seed % 100), by: 20, vx: 2, vy: 2, hits: 0 }),
  // One frame of rules: no clock, no DOM, no Math.random. Returns the frame's events.
  step(s, input) {
    s.px = Math.max(0, Math.min(W - 32, s.px + 3 * PAD.axis(input, 'Left', 'Right')));
    s.bx += s.vx;
    s.by += s.vy;
    if (s.bx <= 0 || s.bx >= W - 4) s.vx = -s.vx;
    if (s.by <= 0) s.vy = -s.vy;
    if (s.by >= H - 12 && s.bx + 4 > s.px && s.bx < s.px + 32 && s.vy > 0) {
      s.vy = -s.vy;
      s.hits++;
      return [{ type: 'hit' }];
    }
    if (s.by >= H) Object.assign(s, { bx: W / 2, by: 20, vy: 2 });
    return [];
  },
  // State → picture. Called after each step; reads the state only.
  present(s, _events, stage) {
    stage.begin(rgba(16, 20, 40));
    stage.rect(s.bx, s.by, 4, 4, rgba(255, 255, 255));
    stage.rect(s.px, H - 8, 32, 4, rgba(80, 200, 255));
  },
  snapshot: (s) => ({ ...s }),
  restore: (d) => ({ ...d }),
};

const h = new GameHarness(Hello, new Stage(W, H), 7);
const live = [];
for (let f = 0; f < 600; f++) {
  h.advance({ held: f % 120 < 60 ? PAD.bit('Left') : PAD.bit('Right') });
  live.push(h.hash());
}
// Re-simulate the recorded tape from scratch and compare every frame's state hash.
console.log(firstDivergence(live, replayHashes(Hello, h.tape))); // 0: identical
```

Running the full example plays 600 frames with an autopilot, replays them, and then shows
what happens to a game that cheats with `Math.random`:

```text
$ node examples/hello-stage.mjs
played 600 frames, 6 hits, final state hash a57ee72bdc43feb0
replayed the 600-frame tape: every frame identical
with Math.random in step: diverged at frame 262
```

In a browser, the same game module goes to a `ReplaySession` (real-time frames, replay,
rewind, verify) and `@rosie-engine/web` (keyboard, touch and gamepad input, Web Audio, the
canvas). [`games/glowmoth-hollow/src/host/main.ts`](games/glowmoth-hollow/src/host/main.ts)
is a complete host in about 130 lines.

## How it works

```mermaid
flowchart LR
  subgraph Host["Host (browser or Node)"]
    IN["Input<br/>keys, touch, gamepad"]
    OUT["Canvas / Web Audio"]
  end
  subgraph Engine["Engine (core)"]
    TAPE[("Tape<br/>input per frame")]
    HASH[("State hash<br/>per frame")]
  end
  subgraph Game["Game"]
    STEP["step(state, input)<br/>pure rules"]
    STATE[("State<br/>plain data")]
    PRESENT["present(state, events, output)"]
  end
  OUTPUT["Output<br/>NesConsole · SnesConsole · Stage<br/>PolyConsole · QuadConsole"]

  IN -->|FrameInput| TAPE --> STEP --> STATE --> PRESENT --> OUTPUT -->|RGBA, sound| OUT
  STATE --> HASH
```

Because `step` sees nothing but the state and the frame's input, the tape alone rebuilds
every state. The engine builds its tools on that: **Verify** replays the tape and compares
hashes, **rewind** and **save states** restore a snapshot and present again, **golden tapes**
pin a game's behaviour in CI, and **rollback netplay** re-simulates frames when a late input
arrives.

The packages form layers, and a test checks every import:

```mermaid
flowchart BT
  core["@rosie-engine/core<br/>loop, input, replay, netplay"]
  render2d["@rosie-engine/render2d<br/>2D Stage, style rules, WebGL"]
  nes["@rosie-engine/nes<br/>virtual NES"]
  snes["@rosie-engine/snes<br/>virtual SNES"]
  poly["@rosie-engine/poly<br/>32-bit style 3D"]
  quad["@rosie-engine/quad<br/>32-bit style quads and planes"]
  web["@rosie-engine/web<br/>browser host pieces"]
  render2d --> core
  nes --> core
  snes --> core
  poly --> core
  quad --> core
  quad --> poly
  web --> core
  nes -.->|nes/render2d entry only| render2d
  snes -.->|snes/render2d entry only| render2d
```

## Screenshots

| Lumen Spire (NES)                                                                          | Saltwind Saga (SNES)                                                                         | Glowmoth Hollow (render2d)                                                                       | Firefly Night (NES limits)                                                                                        |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| <img src="docs/media/lumen-spire-1.png" alt="Lumen Spire: climbing the tower" width="256"> | <img src="docs/media/saltwind-saga-1.png" alt="Saltwind Saga: the Mode 7 title" width="256"> | <img src="docs/media/glowmoth-hollow-1.png" alt="Glowmoth Hollow: the title" width="256">        | <img src="docs/media/firefly-night-1.png" alt="Firefly Night: the jar lights one palette block" width="256">      |
| <img src="docs/media/lumen-spire-2.png" alt="Lumen Spire: higher up" width="256">          | <img src="docs/media/saltwind-saga-2.png" alt="Saltwind Saga: the village" width="256">      | <img src="docs/media/glowmoth-hollow-2.png" alt="Glowmoth Hollow: in the hollow" width="256">    | <img src="docs/media/firefly-night-2.png" alt="Firefly Night: dawn, the light grown by whole blocks" width="256"> |
|                                                                                            | <img src="docs/media/saltwind-saga-3.png" alt="Saltwind Saga: a battle" width="256">         | <img src="docs/media/glowmoth-hollow-3.png" alt="Glowmoth Hollow: the clear screen" width="256"> |                                                                                                                   |

## Example games

| Game                                     | Output                      | Shows                                                                                  | Build                    |
| ---------------------------------------- | --------------------------- | -------------------------------------------------------------------------------------- | ------------------------ |
| [Lumen Spire](games/lumen-spire)         | Virtual NES                 | The recommended layout (content → sim → present → host), an object table, golden tapes | `npm run build:game`     |
| [Saltwind Saga](games/saltwind-saga)     | Virtual SNES                | Mode 7, HDMA, windows, colour math, wide pictures, a bot that plays to the ending      | `npm run build:saltwind` |
| [Glowmoth Hollow](games/glowmoth-hollow) | render2d, `STYLE_NES_LOOSE` | A camera, parallax, tile collisions, style reports, an optional WebGL backend (`?gl`)  | `npm run build:glowmoth` |
| [Firefly Night](games/firefly-night)     | Virtual NES                 | The NES limits at work, with a panel that shows and switches them (below)              | `npm run build:firefly`  |

Each game's README lists its controls and layout. The games are MIT like the engine, so you
can start your own from a copy of one.

### NES limits you can see

Firefly Night is a catching game that keeps the console's limits on, and gets busier until
it runs into each of them. A panel beside the screen shows what the hardware is doing and
can switch the limits off; the switches are recorded in the tape like any input, so replays
and Verify show them on the same frame. Another switch plays the sound through the sound
chip's synthesized waveforms (`@rosie-engine/nes/apu`, streamed by `PcmStreamSink`) instead
of Web Audio voices; `node scripts/demo-media.mjs --wav` writes the golden tape's sound
that way to a WAV file.

| Limit                       | In the game                                                                                                                                                          | How it is modelled                                                                                                                                                                                                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 8 sprites per scanline      | A swarm on one line: the ninth and later are not drawn                                                                                                               | `NesConsole.spriteLimit`; the panel charts sprites per scanline                                                                                                                                                                                              |
| 64 sprites in OAM           | At dawn there are more objects than OAM holds                                                                                                                        | `SpriteList` refuses the 65th                                                                                                                                                                                                                                |
| Flicker                     | Sprites take turns on full lines (alternate frames, rotate, or off)                                                                                                  | The game reorders OAM each frame; the child always goes first                                                                                                                                                                                                |
| CPU time (slowdown)         | A crowded frame takes longer than one video frame: lag frames, the game slows                                                                                        | `CycleBudget` with the game's own cycle estimates (`estimateWorkload`); no 6502 runs                                                                                                                                                                         |
| One palette per 16x16 block | The jar's light grows in whole blocks; brighter is a palette swap                                                                                                    | `TileLayer` attributes; the panel can lay the attribute grid over the screen                                                                                                                                                                                 |
| Scroll splits               | The score line stays put over a scrolling garden                                                                                                                     | `VirtualPpu` scroll splits, one per line from the given scanline                                                                                                                                                                                             |
| Two nametables of VRAM      | Panning up the trees into the morning sky (after a night, or with the panel's look-up switch), 31 rows are on screen but VRAM holds 30: one edge shows the wrong row | Vertical mirroring; rows streamed from the far edge to the near one; the panel can switch to horizontal mirroring (32 columns: the right edge goes wrong instead) or a four-screen cartridge (no errors) or hide 8 lines top and bottom like a TV's overscan |
| One sound-effect voice      | An effect cuts off or is refused by priority, and silences the music it covers                                                                                       | `SoundArbiter` in `VirtualApu`; music notes name their channel                                                                                                                                                                                               |

The edge errors, each frame drawn twice: with two nametables of VRAM (left) and with
four-screen VRAM, which has room for every row and column on screen (right).
`npm run media` picks the frame where the two differ most.

|                                                                                      | Two nametables                                                                                                                                            | Four-screen VRAM                                                                                                                        |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Vertical mirroring, panning up: 31 rows on screen, 30 in VRAM                        | <img src="docs/media/firefly-night-edge-vertical.png" alt="Panning up with vertical mirroring: the bottom edge shows sky over the soil" width="256">      | <img src="docs/media/firefly-night-edge-vertical-four.png" alt="The same frame with four-screen VRAM: the soil is whole" width="256">   |
| Horizontal mirroring, scrolling: 33 columns on screen, 32 in VRAM (left 8 px masked) | <img src="docs/media/firefly-night-edge-horizontal.png" alt="Scrolling with horizontal mirroring: the tree at the right edge turns into sky" width="256"> | <img src="docs/media/firefly-night-edge-horizontal-four.png" alt="The same frame with four-screen VRAM: the tree is whole" width="256"> |

Not modelled: the CPU itself (costs are estimates, not counted cycles), changes in the
middle of a scanline, OAM decay, and the APU's timing (its interrupts and the CPU cycles the
DMC takes). By default the browser plays a light approximation of the chip's sound; the
synthesized waveforms are a switch on the panel.

## Commands

```sh
npm test           # tsc -b, every engine and game suite in parallel, API check
npm run check      # lint + test + format check
npm run check:fast # the same without the golden tapes, for quick checks while working
npm run test:browsers # the golden tapes, Saffron Run and StageGl in Chromium, Firefox and WebKit (Playwright)
npm run coverage   # c8 with thresholds (95% lines, 90% branches, 90% functions)
npm run bench      # synthetic benchmark (Node)
npm run media      # re-render the README's screenshots and animations into docs/media
npm run build:game # example game → games/lumen-spire/dist-web/index.html
npm run build:saltwind # SNES example → games/saltwind-saga/dist-web/index.html
npm run build:glowmoth # render2d example → games/glowmoth-hollow/dist-web/index.html
npm run build:firefly  # NES limits demo → games/firefly-night/dist-web/index.html
npm run build:harbor   # 32-bit style 3D stealth demo → demos/harbor-night/dist-web/index.html
npm run build:lantern  # 32-bit style fighting game → demos/lantern-duel/dist-web/index.html
npm run build:cinder   # 32-bit style shoot-'em-up → demos/cinder-tide/dist-web/index.html
npm run build:moonlit  # the 32-bit 3D limits → demos/moonlit-gallery/dist-web/index.html
npm run build:wide-demo # wide picture demo → demos/wide-picture/dist-web/index.html
npm run build:rift     # three eras in one picture → demos/era-rift/dist-web/index.html
npm run build:gpu-present # showing pictures with the GPU → demos/gpu-present/dist-web/index.html
npm run golden:game    # re-record Lumen Spire's golden behaviour (after a deliberate change)
npm run golden:saltwind # the same for Saltwind Saga
npm run golden:glowmoth # the same for Glowmoth Hollow
npm run golden:firefly  # the same for Firefly Night
```

Packages: `@rosie-engine/core`, `@rosie-engine/nes`, `@rosie-engine/snes`,
`@rosie-engine/web`, `@rosie-engine/render2d`, `@rosie-engine/poly` (called
`@retro-engine/*` before 0.13.0). `CHANGELOG.md` lists every change and migration note.

## Repository layout

```
package.json            npm workspaces: packages/core, packages/nes, packages/snes, packages/web, packages/render2d, packages/poly, packages/quad, games/*
tsconfig.base.json      shared strict compiler options
tsconfig.json           solution file: project references (tsc -b)
packages/
  core/                 @rosie-engine/core — no dependencies
  nes/                  @rosie-engine/nes  — depends on core; its /render2d entry on render2d
  snes/                 @rosie-engine/snes — depends on core; its /render2d entry on render2d (experimental)
  web/                  @rosie-engine/web  — browser host pieces for any console; depends on core
  render2d/             @rosie-engine/render2d — general 2D software renderer; depends on core (experimental)
  poly/                 @rosie-engine/poly — 3D in the 32-bit console style; depends on core (experimental)
  quad/                 @rosie-engine/quad — drawing with quads, the other 32-bit way; depends on core and poly (experimental)
games/lumen-spire/      NES example game built on the engine (see its README)
games/saltwind-saga/    SNES example: an original JRPG demo (see its README)
games/glowmoth-hollow/  render2d example: an original platformer in STYLE_NES_LOOSE (see its README)
games/firefly-night/    NES limits demo: sprite flicker, slowdown, palette blocks (see its README)
demos/wide-picture/     wide and tall pictures on NES and SNES
demos/harbor-night/     a 32-bit style 3D stealth demo on poly (plain JS, docs/PLAN-harbor-demo.md)
demos/lantern-duel/     a 32-bit style 3D fighting game on poly (docs/PLAN-lantern-duel.md)
demos/cinder-tide/      a 32-bit style 2D shoot-'em-up on poly's sprites (docs/PLAN-cinder-tide.md)
demos/moonlit-gallery/  the 32-bit 3D limits, one exhibit each, switchable (docs/PLAN-moonlit-gallery.md)
demos/saffron-run/      a desert race on quad: an endless turned floor, quads, see-through tricks (plain JS)
demos/era-rift/         one game drawn as NES, SNES and 32-bit 3D at once, split by a moving rift or mixed (prototype)
demos/gpu-present/      experiment: console pictures shown by WebGL2, checked and timed (RESULTS.md)
examples/               the smallest game, run headless (hello-stage.mjs)
tests/                  engine suites; import only by package name
bench/                  benchmark; imports only by package name
scripts/                API reports, release tags, README media (demo-media.mjs)
docs/                   design plans, the logo and README media
```

Each package's main entry is `src/index.ts`. Some have more, listed in the `exports` of their
`package.json`: `core/retro`, `core/world2d` and `core/lint`, `nes/render2d` and `nes/apu`,
`snes/render2d` and `snes/dsp`, `poly/audio` and `poly/console`, `quad/audio`. A package builds to `dist/` as plain
ES2020 JavaScript with declarations; no source maps, since the output reads almost line for
line like the source.

Another project can install `core`, `render2d`, `nes`, `poly` or `quad` straight from GitHub,
without a registry: each release has a tag per package that holds only that package, built
(`scripts/release-git-tags.mjs` makes them). Its engine dependencies come with it.

```sh
npm install "github:tanghen2003/rosie-engine#quad-v0.18.0"
```

Rules, each enforced by a check:

| Rule                                                                                                                                                          | Enforced by                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `core` imports no package; the others import only core, except that `quad` also imports poly, and the `/render2d` entries of `nes` and `snes` import render2d | `clean-source.test.mjs`, ESLint, and the packages' declared dependencies |
| Relative imports stay inside their package                                                                                                                    | `clean-source.test.mjs`, ESLint                                          |
| Every source file is reachable from an entry point                                                                                                            | `clean-source.test.mjs`                                                  |
| No ROM address annotations (`$XXXX`)                                                                                                                          | `clean-source.test.mjs`                                                  |
| Tests and benchmark use the public API only                                                                                                                   | all imports are by package name                                          |

## The game interface

In TypeScript, a game is a typed `GameModule`:

```ts
import { GameModule, FrameInput, ReplaySession } from '@rosie-engine/core';
import { NesConsole } from '@rosie-engine/nes';

// 1. The game: pure rules plus a presenter. State must be plain data (stateHash checks it).
const MyGame: GameModule<State, GameEvent, NesConsole, FrameInput> = {
  init: (seed) => ...,                       // seed → state
  step: (state, input) => events,            // one frame; no clock, DOM or Math.random
  present: (state, events, console) => ...,  // state → console.ppu / console.apu
  snapshot: (state) => plainData,
  restore: (data) => state,
};

// 2. The host: @rosie-engine/web supplies input, audio, canvas and the frame loop;
//    ReplaySession runs the game in real time with replay tools.
```

If `step` throws, the run stops: its state may be half changed, so playing on could not be
replayed. The session's tape and hashes stay valid up to the last whole frame,
`session.harness.failure` holds the frame, the input and the exception, and `rewind()` or
`loadState()` continues the run. An exception in `present` is reported and play goes on.

## Determinism rules

A run must replay identically on any machine and in any browser (replays, Verify, golden
tapes and netplay all depend on it). `npm run test:browsers` replays every
game's golden tapes in Chromium, Firefox and WebKit and checks each frame against the
recording made under Node. In `init`, `step`, `snapshot`, `restore` and
everything they call:

- No `Math.random`: keep a generator in the state, seeded from the run's start. Core's
  `seedRandom`, `nextRandom` and `randomBelow` (xorshift32) keep it as one integer.
- No clocks, timers, DOM, storage or network (`Date`, `performance`, `setTimeout`, ...).
- No `Math.sin`, `cos`, `tan`, `atan2`, `exp`, `log`, `pow`, `**`, `cbrt` or `hypot`: the
  language lets each engine approximate them, so results can differ between browsers.
  Use `fixedSin`, `fixedCos`, `fixedAtan2`, `fixedVector` and `isqrt` (integers; angles
  in 4096 units per turn, results in 16.16 fixed point). `+ - * /`, `Math.floor`, `round`,
  `abs`, `min`, `max`, `sqrt` and integer operations are exact and allowed.
- State is plain data (`stateHash` refuses anything else).

`DETERMINISM_RULES` from `@rosie-engine/core/lint` turns these into ESLint errors:

```js
// eslint.config.mjs
import { DETERMINISM_RULES } from '@rosie-engine/core/lint';
export default [{ files: ['src/sim/**/*.ts'], rules: DETERMINISM_RULES }];
```

Verify still catches what lint cannot (for example a bug that reads uninitialised data).

## Packages

### `@rosie-engine/core`: game loop, replay, data structures

| Area             | Modules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Running a game   | `GameHarness` (the `GameModule` interface: optional async `prepare`, `init` from a start that is any plain data, optional `restore` (without it, restoring re-simulates the tape); a harness that steps, presents, records the tape and snapshots; `GameHarness.create`, `prepareGame`; `RealtimeDriver` for wall-clock frames, with `onFrame` and `attach`; `rewindTo` an earlier frame; `failure` after a `step` that threw; `replayHashes`, `firstDivergence`), `FixedFrameClock`, `FrameScheduler`, `CycleBudget`                                                                                                                                                                                                                        |
| Replay & testing | `ReplaySession` (live session with per-frame hashes (`hashAt`), run snapshots, `verify()` and incremental `startVerify()`, watching the last run at 1-8x, `playTape()` for loaded tapes, `rewind(frames)`, `saveState()` / `loadState()`), `TapeFile` (`encodeTape` / `decodeTape`: versioned, run-length encoded tapes for `FrameInput` (v2, v4 with axes) or any plain-data input and start (v3, with validators; also `FrameInput` with a game's own fields); old formats still read), `BehaviorRecorder` (`recordBehavior`, `firstBehaviorDifference`, `fnv32`), `StateHash` (canonical hash of plain data; rejects anything that would not survive a snapshot), `CompactLog` (`InputLog`, `HashLog`: per-frame records in typed arrays) |
| Netplay          | `RollbackSession` (experimental): rollback netplay for 2-8 players over any transport: input delay, prediction, rollback, waiting for slow peers, resending until acknowledged, state hash checks (`onDesync`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Input            | `FrameInput` (held buttons, in-frame edges and host commands: lossless, so a press-and-release within one frame survives), `InputMapper` (physical ids → buttons, `sampleFrame()`), `buttonSet` (read input by name: `held`, `pressed`, `released`, `axis`; `NES_PAD` in nes), `HeldInput`                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Objects & state  | `ObjectTable` (typed-array table, one array per field), `SlotPool`, `BoundedEventQueue`, `LruCache`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Motion & display | `Animation`; retro: `ScrollCamera`, `MaskedTileLookup`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Audio logic      | `AudioSink` (the playback interface any console's audio drives), `PcmSource` (sample-accurate sound as PCM, for `PcmStreamSink`), `MusicLoop`; retro: `SoundArbiter` (one effect voice with priority and channel ownership)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

| Output | `RasterOutput` (a picture of any size as RGBA) and `SnapshottableOutput`: what a console offers hosts and the harness, so hosts draw any console the same way |

**`@rosie-engine/core/retro`**: helpers that model retro hardware and original-game
behaviour: `ScrollCamera` (fixed-point travel, 16-bit wrap), `CycleBudget` and
`FrameScheduler` (slowdown and lag frames; `CycleBudget.snapshot` / `restore` keep a budget
in the game's state), `MaskedTileLookup`, `SoundArbiter`. The main
entry re-exports them throughout 1.x; import them from `core/retro`. The main entry is
planned to drop them in 2.0.

**`@rosie-engine/core/world2d`** (experimental): a 2D world for `step`, as plain integer
data, for every console and renderer.

| Export                                                  | What it does                                                                                                                         |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `boxesOverlap`                                          | Whether two boxes share any point (edges that only touch do not count)                                                               |
| `moveBox`                                               | Moves a box through solid tiles, x then y, stopping flush; a fast box never passes through a wall. Returns the side hit on each axis |
| `boxTouchesTile`                                        | Whether any tile under a box passes a test (spikes, ladders, standing on ground)                                                     |
| `moveBody`, `bodyBox`, `dropThrough`                    | A platform game's body: gravity up to a top speed, walls, landing (`onGround`, `landed`), one-way ledges and dropping through them   |
| `GridMap`                                               | A map of cells of any kind: sliding along walls, lines of sight                                                                      |
| `camera2d`, `followCamera`, `clampCamera`, `parallax`   | A camera in the game's state: follows with a dead zone, lerp and world bounds                                                        |
| `regionAt`, `panCamera`                                 | Rooms: which one a point is in, and panning the view into it                                                                         |
| `cameraShake`, `startShake`, `stepShake`, `shakeOffset` | A fading shake, apart from the camera's position and the game's random numbers                                                       |

Jump feel (buffering, late presses, short hops) and slopes are the game's: see `moveHero` in
[Glowmoth Hollow](games/glowmoth-hollow/src/sim/step.ts).

### `@rosie-engine/nes`: virtual NES hardware

| Area            | Modules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Virtual console | `NesConsole` (video + audio + renderer as one output; `spriteLimit`), `VirtualPpu` (CHR, nametables with every mirroring mode, palette RAM, OAM, scroll, `setScrollSplits`), `TileLayer` (the background in tile coordinates on the 64x60 plane: `set`/`get`, `setRow`, `setColumn`, `fill`, `drawMap`, `drawBlock` metatiles, `setPalette`/`fillPalette`; wraps and packs attributes for you), `SpriteList` (sprites and metasprites by screen position and named flips), `setTile`/`tilePixel` (tile graphics drawn as text), `setPalettes` (palettes by name), `PpuRenderer`, `VirtualApu` (music and effect state; `AudioSync` sends changes to an `AudioSink`) |
| Video helpers   | `NesNametableLayout`, `NametableMemory`, `NesVramQueue`, `NesChrRam`, `NesPaletteRam`, `ChrTileAtlas`, `SpriteAtlas`, `SheetRenderer`, `NesSpriteRaster`, `NesOamBuilder`, `OamMemory`, `GraphicsPrimitives`                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Sound chip      | `@rosie-engine/nes/apu` (experimental, its own entry): `NesApuSynth` plays the console's sound commands as PCM with the 2A03's rules (two pulses with duty, envelope and sweep, triangle with its linear counter, noise with its 15-bit shift register, DMC delta samples, frame counter, the non-linear mixer); scores are register writes per video frame; `scoreFromNotes` writes one from notes                                                                                                                                                                                                                                                                 |
| Timing & input  | `NesFrameClock` (NTSC/PAL constants and frame counters), `NesController` (button bits, default bindings)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Debug views     | `PpuDebugViews`: nametable plane, pattern tables, palette RAM, scroll segments, sprite boxes and sprites per line, as RGBA buffers and plain data                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Testing         | `observeNesConsole`: one golden observation per frame (pixel hash, events, music, effect)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

Sprite-0 hit is reported after each render (`renderer.sprite0Hit`: where sprite 0 first met the
background), for ports that place a split there. The sprite overflow flag is computed when
asked: `nesSpriteOverflow(ppu)` gives the first line where the hardware sets it, with its
evaluation bug that reads tile, attribute or X bytes as Y (`'ideal'` gives the bug-free
line), so games that never read it do not bundle it.

The mask's greyscale and colour emphasis bits (`mask.greyscale`, `mask.emphasis`) change
every colour, backdrop included. The system palette may hold 64 colours (the emphasis sets
are then derived, an approximation) or 512 (eight measured sets, used as they are).

Mid-frame register changes are plain data from the start of a line, as games make them in
the horizontal blank: scroll through `setScrollSplits`, and mask, pattern tables and palette
through `setLineWrites` (the same shape as the SNES's `setHdma`, kept in snapshots). A PPU
takes them with the option `lineWrites: NES_LINE_WRITES`
(`new NesConsole(palette, 'vertical', { lineWrites: NES_LINE_WRITES })`), so games without
them do not bundle their check and cursor. In render2d, colour line writes (palette,
greyscale, emphasis) become `paletteLines`, which `STYLE_NES_STRICT` reports, so such a
frame is outside STRICT; layer, clipping and pattern table writes stay inside it.

A CHR ROM larger than the 8 KiB of pattern tables can be switched in banks of 1, 2, 4 or 8
KiB (`new NesConsole(palette, 'vertical', { chr: new ChrBanks({ rom, bankSize }) })`, `setChrBank`, and
`{ target: 'chrBank' }` line writes to switch under a status bar), as mapper boards do;
snapshots hold the bank numbers and the ROM's hash, not the ROM.

Not modelled: changes in the middle of a line, and the rest of a mapper (program banks,
its IRQ counter: scroll splits and line writes stand for what it is used for).
`VirtualApu` holds sound commands, not waveforms; `NesApuSynth` turns them into PCM on the
playback side (a pure function of the command state, so rewinds sound the same), without
the DMC's CPU cycle theft or the APU's interrupts.

### `@rosie-engine/snes`: virtual SNES hardware (experimental)

| Area            | Modules                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Virtual console | `SnesConsole` (video + audio + renderer as one 256x224 output), `VirtualSnesPpu` (64 KiB VRAM in words, 256-color CGRAM, 128-sprite OAM via `setSprites`, BG modes 0-7 (2, 4 and 6 with offset-per-tile; 5 and 6 hi-res), 8x8 and 16x16 BG tiles, map sizes up to 64x64, main/sub screens, color math, master brightness, mosaic, Mode 7 registers, `setHdma` per-scanline writes), `SnesRenderer` |
| Tiles & color   | `encodeTile`/`decodeTile`/`tilePixel` (2, 4 and 8 bpp planar), `mapEntry`/`readMapEntry`, `SnesTileBank` (deduplicates tiles, mirrored ones included), `sliceTiles`, `rgb15`/`toRgb15`/`rgb24`/`mixRgb15` (BGR555)                                                                                                                                                                                 |
| Mode 7          | `mode7Words` (pack the 128x128 plane), `mode7Matrix` (rotate and zoom), `mode7Perspective` (a perspective floor as one matrix per line through HDMA)                                                                                                                                                                                                                                               |
| Sound & input   | `VirtualSnesAudio` (eight-voice command model; `AudioSync` from core plays it), `SNES_PAD`/`SNES_BUTTON` (12 buttons), `SNES_KEYBOARD`, `SNES_GAMEPAD`                                                                                                                                                                                                                                             |

Windows: `ppu.window` holds two spans (moved per line through HDMA `target: 'window'`),
per-layer settings (enable, invert, or/and/xor/xnor), main and sub screen masks, and the
color window (`clip` to black, `prevent` math). Debug views: `drawSnesCgram`,
`drawSnesTiles`, `drawSnesBgMap` (the Mode 7 plane too), `snesSpriteBoxes`,
`snesSpritesPerLine`, `snesSpriteLoad` / `drawSnesSpriteLoad` (sprites and slivers per
line against the hardware limits); `observeSnesConsole` makes golden observations like the
NES one.

Sprite limits as the hardware has them: `renderer.spriteFlags` reports range over (more
than 32 sprites on a line) and time over (more than 34 slivers) per line, whatever
`spriteLimit` draws. `ppu.obj.firstSprite` rotates sprite priority (evaluation starts
there), and `SnesConsole.spriteDropOrder = 'hardware'` drops the front sprites' slivers on
a time over, as the PPU does, instead of the back ones (`'rosie'`, the default).

Offset-per-tile: in modes 2 and 4, BG3's tilemap is a table of scroll offsets for BG1 /
BG2, one per 8-pixel column (column scrolling, waves, falling columns). `optEntry` makes
an entry and `writeOffsetColumns(ppu, columns)` writes them where the PPU reads them.

Hi-res: `new SnesConsole({ hires: true })` draws a picture twice as wide (512x224;
`pixelAspect` 0.5). Modes 5 and 6 use 16-pixel-wide tiles and interleave the sub screen
(even half-pixels) with the main screen (odd); `ppu.pseudoHires` interleaves any mode;
other lines draw each pixel twice, so a game can switch to mode 5 for fine text with an
HDMA `'mode'` write. Sprites, windows and mosaic stay in 256-pixel units.
Interlace: `new SnesConsole({ interlace: true })` weaves both fields into a picture twice
as tall (256x448, or 512x448 with `hires`). `ppu.bgInterlace` gives modes 5 / 6 a BG line
per field (true 448-line detail); `ppu.objInterlace` shows every other sprite row, so
sprites look half as tall. HDMA lines stay field lines.

Direct color (`ppu.directColor`: 8bpp layers take BGR555 from the pixel and the map
entry's palette bits) and EXTBG (`ppu.extBg`: Mode 7's BG2 with per-pixel priority) are
off by default. HDMA can switch the BG mode (`target: 'mode'`) and a layer's tilemap or
tile address (`target: 'bgRegs'`) from a line on, e.g. a Mode 7 floor above a mode 1
status bar. Plan: `docs/PLAN-snes-fidelity.md`.

Not modelled: the CPU and the sound CPU, DMA and HDMA timing, changes in the middle of a
line, and the cartridges' enhancement chips. HDMA writes are plain data that apply from
their line onward. Like the NES APU, the sound unit holds commands, not waveforms.

`@rosie-engine/snes/dsp` (a separate entry point) models the sound DSP for a
sample-accurate path: `SnesDsp` plays BRR samples from 64 KiB of audio RAM on eight
voices with pitch, interpolation, ADSR / GAIN envelopes and volumes, noise, pitch
modulation and an echo with an 8-tap FIR in the same audio RAM, in integer maths at
32 kHz, so its output can be hashed in tests. It does not run SPC700 programs.
Songs are data (`SnesSong`: BRR instruments and notes by frame); `snesAramLayout` places
them in audio RAM and `SnesDspSource` plays them as a pure function of (track, frame), so
a seek after a rewind or rollback gives the same samples as playing on.
Samples come from WAV files through `rosie-brr in.wav out.brr [--rate N] [--loop SAMPLE]`
(or `encodeBrr` / `readWav` / `resamplePcm`), and `snesAramReport` lists what each part of
audio RAM uses, for a build log.

### `@rosie-engine/web`: browser host pieces

| Module          | Purpose                                                                                                                                                                                                                                                                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ChipAudioSink` | An `AudioSink` on Web Audio: square, triangle, sawtooth, sine and noise voices, sampled instruments (loop, any pitch), an optional echo, and music channels muted by the sound unit; songs and effects are data from the game. It approximates NES and SNES sound but emulates neither. Silent until `unlock()` is called from a user gesture |
| `PcmStreamSink` | An `AudioSink` that streams a console's `PcmSource` (a DSP or synth model) through Web Audio in short chunks; it follows the music on a wall clock (a late `unlock()` or audio-clock drift re-seeks), and a seek after a restore keeps the queued chunks. `fps` must equal AudioSync's. Silent until `unlock()`; `volume`, `close()`          |
| `bindInput`     | Keyboard, on-screen touch buttons and the first gamepad → an `InputMapper`. It releases everything on focus loss or when a gamepad is unplugged. `STANDARD_GAMEPAD` maps the W3C standard layout                                                                                                                                              |
| `ConsoleCanvas` | Draws any `RasterOutput` (`NesConsole`, or another console of any size) on a 2D canvas with one reused `ImageData`; `fitCanvas` sizes the canvas. `NesCanvas` is the deprecated old name                                                                                                                                                      |
| `runFrameLoop`  | `requestAnimationFrame` loop; one throwing frame is reported and the loop continues                                                                                                                                                                                                                                                           |
| `SaveSlots`     | Named saves (e.g. `ReplaySession.saveState()`) in localStorage with their time; `save` returns false instead of throwing when storage is off or full                                                                                                                                                                                          |
| `DebugOverlay`  | A panel over any game run by a `ReplaySession`: frame, hash, fps, work time, record size, rewind range, replay progress; a key toggles it and a dropped tape file goes to the host                                                                                                                                                            |
| `broadcastLink` | A BroadcastChannel link between tabs of one browser, enough to play a `RollbackSession` between two tabs                                                                                                                                                                                                                                      |

### `@rosie-engine/render2d`: general 2D renderer (experimental)

A software renderer for games that do not want a virtual console's limits: any picture up to
1280x720, drawn the same on every engine (see `docs/PLAN-render2d.md`).

| Module                                                             | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Stage`                                                            | A `RasterOutput` drawn from scratch each frame: `begin(background)`, then `image` (flips, alpha, tint, rotation in `ANGLE_UNITS` and 8.8 scale about the centre), `tilemap` (scroll, `parallax`, `wrap` on both axes, one or none; only the visible part is drawn), `rect`, `line`, `text`, `clip`, by layer                                                                                                                                                                                                     |
| `Image2d`                                                          | Packed RGBA pixels (`rgba`), `frame`/`frames` for sprite sheets, `fromRgba` for decoded images; `tileset` and `tileMap` for tilemaps                                                                                                                                                                                                                                                                                                                                                                             |
| `BitmapFont`                                                       | Fixed-width glyphs from a grid of cells; `measure`, newlines                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `Camera2d`, `camera2d`, `followCamera`                             | A camera as integer data in the game's state: follows a target with a dead zone, lerp and world bounds; `stage.view(camera.x, camera.y)` then draws in world coordinates, and `visible` skips what is off screen                                                                                                                                                                                                                                                                                                 |
| `tileAt`, `setTile`                                                | Read and change a tile map in `step` (collisions, doors, breakable blocks)                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `Style`, `STYLE_NES`, `STYLE_SNES`, `STYLE_NES_LOOSE`              | Optional retro rules for a Stage (`new Stage(256, 240, STYLE_NES)`; the NES presets and `NES_COLORS` come from `@rosie-engine/nes/render2d`, the SNES ones from `@rosie-engine/snes/render2d`): resolution, palette, rotation, scale, alpha levels, sprites per line (with flicker), tile size; each `'check'` (report) or `'enforce'` (apply). `stage.violations` lists what broke a rule this frame; `checkOnly` turns a preset into reports; `styleReport` gives lines for `DebugOverlay`                     |
| `nesTileset`, `chrTileset`, `tileFrame`, `nesPalette`              | NES art as render2d assets (`@rosie-engine/nes/render2d`): a PPU game's tile rows, CHR bytes and `PaletteSet` become a tileset and a 32-colour `Palette`, drawn on a Stage with PpuRenderer's pixels; no art is redrawn                                                                                                                                                                                                                                                                                          |
| `AssetPack`                                                        | A game's images, frames, groups, fonts and tilesets in one `.r2d` file, read in `prepare` with `AssetPack.decode`; no PNG decoding at run time                                                                                                                                                                                                                                                                                                                                                                   |
| `buildAssetPack`, `rosie-pack`                                     | Build a pack from PNG files and a JSON spec, with style checks per frame, tile or glyph (`colorsPerSprite`, `tileSize`, `alpha: "binary"`, `palette`) that name the image and place; the command fails the build on a problem unless `--warn`                                                                                                                                                                                                                                                                    |
| `Palette`, `IndexedImage`, `tileAttr`                              | Indexed art drawn through a palette chosen at draw time: palette cycling, recolouring, sub-palettes (`paletteOffset`); tile maps with per-cell palette numbers, flips and a front bit (`frontLayer`), as on a console                                                                                                                                                                                                                                                                                            |
| `drawNesTo` / `drawSnesTo`, `useNesRender2d` (`/render2d` entries) | The console picture as Stage commands, pixel for pixel the same as the console renderer (known difference: on the SNES with mosaic, HDMA that changes a layer's scroll, Mode 7 matrix or screen inside a mosaic block); `useNesRender2d` / `useSnesRender2d` render through it. A separate entry, so games that skip it do not bundle render2d                                                                                                                                                                   |
| `StageOutput`                                                      | A Stage plus a sound unit (`VirtualApu` / `VirtualSnesAudio`) for render2d games: sound in snapshots, played with `AudioSync`                                                                                                                                                                                                                                                                                                                                                                                    |
| `windowSpans`, `window`, `colorWindow`                             | Two column spans per row that hide commands (or/and/xor/xnor) and clip or stop colour math                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `composite`, `screen`, `math`, `mosaic`                            | Colour math against a sub screen or fixed colour, master brightness (per row too), mosaic; SNES precision with `bits: 5`                                                                                                                                                                                                                                                                                                                                                                                         |
| `affine`, `affineLines` (tilemaps)                                 | Turned, scaled and perspective tile maps with the SNES's Mode 7 integer steps                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `lineScrollX`, `paletteLines`, `lineBackground`                    | Per-line effects as data: scroll per picture row (status bars, wavy water, parallax bands), palette changes from a row down, a background colour per row (gradients)                                                                                                                                                                                                                                                                                                                                             |
| `stage.output`                                                     | Draws another `RasterOutput` (a `NesConsole`, a `SnesConsole`, another Stage) as an image with the usual options: a console picture as one layer of a bigger scene, scaled, faded or under a HUD. Not a sprite unless `sprite: true`                                                                                                                                                                                                                                                                             |
| `StageGl`                                                          | Optional WebGL2 backend for big pictures and many images: `StageGl.create(canvas)?.draw(stage)` instead of drawing `stage` on a 2D canvas. Same game, state and replays; pixels can differ slightly from the software renderer (blends by one level, rotated edges), so golden tests use software. When the browser loses the WebGL context (a GPU reset, for example) it picks up again by itself once the context is back. `refresh(image or map)` after changing one; `demos/render2d-webgl` compares the two |
| `decodePng`                                                        | A PNG decoder in plain TypeScript (every colour type and bit depth, tRNS; not interlaced): no colour management, so the same pixels everywhere                                                                                                                                                                                                                                                                                                                                                                   |

Every input is an integer and all maths is integer, so golden picture tests can compare
hashes across engines. A Stage keeps nothing between frames and needs no snapshot:
`ReplaySession` (rewind, `loadState`) and `RollbackSession` present again after going back.
Retro looks are optional style rules on a Stage (above); the build step checks assets'
colours per sprite and tile sizes.

### `@rosie-engine/poly`: 3D in the 32-bit console style (experimental)

3D with the look of the 32-bit consoles, written like three.js: build a scene once, move
its objects from the game state each frame, and `renderer.render(scene, camera, fb)`. All
maths is integer, so every engine draws the same pixels. Harbor Night
(`demos/harbor-night`, stealth), Lantern Duel (`demos/lantern-duel`, a fighting game),
Cinder Tide (`demos/cinder-tide`, 2D only) and Moonlit Gallery (`demos/moonlit-gallery`,
the era's limits side by side) are built on it.

| Harbor Night (stealth)                                                                                            | Lantern Duel (fighting)                                                                              | Cinder Tide (2D)                                                                                                 | Moonlit Gallery (limits)                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| <img src="docs/media/harbor-night-play.png" alt="Harbor Night being played: guards and searchlights" width="256"> | <img src="docs/media/lantern-duel-play.png" alt="Lantern Duel being played" width="256">             | <img src="docs/media/cinder-tide-play.png" alt="Cinder Tide being played: the Tidewarden's laser" width="256">   | <img src="docs/media/moonlit-gallery-play.png" alt="Moonlit Gallery: walking through the first exhibits" width="256">                |
| <img src="docs/media/harbor-night-1.png" alt="Harbor Night: lamps on the quay" width="256">                       | <img src="docs/media/lantern-duel-1.png" alt="Lantern Duel: a fireball and a hit spark" width="256"> | <img src="docs/media/cinder-tide-1.png" alt="Cinder Tide: the Spindle, a turned 256-color sprite" width="256">   | <img src="docs/media/moonlit-gallery-1.png" alt="Moonlit Gallery: no depth buffer, crossed slabs drawn in bucket order" width="256"> |
| <img src="docs/media/harbor-night-2.png" alt="Harbor Night: searchlight cones" width="256">                       | <img src="docs/media/lantern-duel-2.png" alt="Lantern Duel: K.O." width="256">                       | <img src="docs/media/cinder-tide-2.png" alt="Cinder Tide: the Tidewarden, its laser and its shadow" width="256"> | <img src="docs/media/moonlit-gallery-2.png" alt="Moonlit Gallery: the four semi-transparent mixes" width="256">                      |
|                                                                                                                   |                                                                                                      |                                                                                                                  | <img src="docs/media/moonlit-gallery-3.png" alt="Moonlit Gallery: a monitor and a mirror drawn through render targets" width="256">  |

```js
const scene = new Scene();
scene.lights = [{ direction: [0, -3, -1], color: [64, 64, 72] }];
const crate = new Mesh(boxGeometry(48, 48, 48), { map: crateTexture });
scene.add(gridMesh(level, 64, lookOfCell), crate);
const camera = new Camera();
const renderer = new PolyRenderer();

function present(state, _events, screen) {
  crate.position.set(state.crate.x, 0, state.crate.z);
  camera.orbit(state.player.x, 0, state.player.z, 500, 660);
  renderer.render(scene, camera, screen.fb);
}
```

| Module                                                                                                    | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Object3D`, `Group`, `Mesh`, `Billboard`, `Vector3`                                                       | The scene graph: position, rotation (`ANGLE_UNITS`) and scale (4.12) per object, children that follow their parent, `getObjectByName`; a mesh is a geometry with a material (color, texture, lit, fog, vertex colors, `blend` / `add` / `subtract` / `quarter`, ground, double-sided); a negative scale mirrors; a billboard always faces the camera                                                                                                                                                                                                                                                                                                                                                                                       |
| `Geometry`, `boxGeometry`, `planeGeometry`, `cylinderGeometry`, `sphereGeometry`, `computeVertexNormals`  | Corners and faces (three or four corners, a normal, uv, corner colors), optional corner normals for smooth light; boxes, planes, fans, discs, cylinders and spheres                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `Scene`, `Camera`                                                                                         | Background, ambient light, up to three directional lights, depth fog (darken or mix); a camera with `lookAt` and `orbit`, whose focal length and near plane may change between renders                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `PolyRenderer`                                                                                            | Turns and projects in 4.12 integers to whole pixels, drops faces that point away or are off the picture, drops, clips or subdivides faces at the near plane, lights faces or corners, fogs each corner, and sorts with an ordering table; viewports; `project` for things drawn over it; counts faces drawn and left out (facing away, near, off the picture); splits four-cornered faces as a fan or the hardware's way (`quadSplit`); options changeable between renders                                                                                                                                                                                                                                                                 |
| `gridMesh`, `GridMap`                                                                                     | A grid level as a few meshes (hidden sides left out); `slide`, `lineClear`, `rayLength` and `sightFan` for the sim                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `triangle`, `polyTexture`, `directTexture`, `subTexture`, `semiTexture`, `OrderingTable`, `Framebuffer15` | The layer below: triangles flat, dithered gouraud or affine-textured (16, 256 or direct colors, texture windows), opaque or mixed four ways, semi-transparent texels (or all of them); a 15-bit picture with a clip rectangle, `dim` for a rectangle, `resetCounts`                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `sprite`, `transformSprite`, `line`, `PixelFont`, `VectorFont`, `PolyScreen`                              | 2D over the 3D: sprites (flip, tint, one-color silhouette, semi-transparent), turned and scaled sprites, gouraud lines, pixel text with the common punctuation, smooth text from a stroke font (soft edges by semi-transparency); the `RasterOutput` hosts draw                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `polyline`, `quad2d`, `TileLayer2d`, `renderer.drawAt`                                                    | The era's other 2D: line strips with each joint drawn once, four-cornered shapes in any triangle mode, tile backgrounds drawn as one sprite per tile (scroll, wrap, flips), semi-transparent `rect` and the unclipped `fill`, and 2D drawing sorted among the faces at a depth                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `AnimationClip`, `RenderTarget`, `parseObj`, `quantizeTexture`, `textureFromVram`, `readTim`              | Keyframe clips posed from a frame number (each remembers its objects); drawing into a texture; OBJ models and RGBA pictures turned into integer geometry and color-table textures; the era's own data as it is: textures and color tables out of video-memory rectangles (`clutFromVram`, `clutPosition`, `clutWord`) and TIM files (`timTexture`)                                                                                                                                                                                                                                                                                                                                                                                         |
| `HardwareCheck`, `POLY_LIMITS_STRICT`, `POLY_LIMITS_HARDWARE`, `POLY_LIMITS_LOOSE`                        | The hardware check: what a frame drew (primitives, weighted fill) against the era's limits (display sizes, per-frame budgets, triangle size, coordinate range, texture size, extensions, a picture not cleared); reports, or with `POLY_LIMITS_HARDWARE` and `mode: 'enforce'` behaves as the hardware did (primitives past the budget not drawn, oversized triangles skipped, corners clamped)                                                                                                                                                                                                                                                                                                                                            |
| `VramLayout`, `packVram`                                                                                  | Where pictures, textures and color tables would go in the era's 1024 x 512 video memory, by its rules (texture pages, a texture at a multiple of its size, tables on 16-unit steps): first-fit placement, a byte report, a debug picture; the hardware check's `vram` rule packs each frame's textures                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `VirtualSpu`, `SpuMixer`, `encodeAdpcm` (`@rosie-engine/poly/audio`)                                      | A sound unit of the era as a command model in the game state: 24 voices playing compressed samples from a 512 KiB sound memory, with pitch, stereo volume, an envelope, reverb and priority stealing; an integer mixer that renders each frame's 735 stereo samples from that state alone, an encoder from 16-bit PCM, `adsrFromRegisters` (an envelope from the era's two register words), and `SpuSequencer`: sequenced music (`SpuSong`: MIDI-like events in ticks played through a bank of tones; `readSeq` for SEQ files, `readVab` for VAB instrument banks and their samples) with program, volume, pan, expression and pitch bend changing sounding notes (`setPitch`, `setVolume`), loops, and voices that sound effects can take |
| `PolyConsole`, `VirtualGpu`, `vramPicture` (`@rosie-engine/poly/console`)                                 | The era's GPU as a virtual device: pictures, textures and color tables live in 1024 x 512 units of video memory; drawing reads textures from it and writes the picture into it (same pixels as the direct path), so color tables changed mid-frame, copies, fills and the mask bit work; one or two pictures with a display area; copy-on-write snapshots                                                                                                                                                                                                                                                                                                                                                                                  |

Vertices snap to whole pixels and textures are not perspective-corrected, so faces wobble
and textures swim as on the hardware; there is no depth buffer, so the ordering table's
buckets decide what is in front. A scene graph lives in the presenter, never in the game
state, so snapshots and replays stay plain data. It emulates no console.

#### What poly models of the 32-bit era

Harbor Night has a collapsible hardware panel beside the screen: the strict check's counts
and report for each frame, a view of video memory, and switches for how the picture is
drawn (quad split, near plane, divide, fog, dither). The switches change only the picture, never
the game, so replays and Verify are the same with any setting. A sound card beside it plays
notes and a test tune through the sound unit; the tune's hash is the same in every engine.

<img src="docs/media/harbor-night-vram.png" alt="Harbor Night's video memory: the 320 x 240 picture at the top left, the 4-bit textures beside it as gray levels, the color tables in the bottom row" width="512">

| Part of the hardware | How poly models it                                                                                                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Geometry             | 4.12 integer transforms, whole-pixel vertices (wobble), no perspective correction (swimming textures); `divide: 'table'` divides as the era's coprocessor did                                                 |
| Ordering table       | Buckets by depth, no depth buffer; faces in the wrong bucket cut through each other                                                                                                                           |
| Pixels               | BGR555, dithered gouraud, four semi-transparency modes, 4 / 8 / 16-bit textures with color tables, texture windows                                                                                            |
| Per-frame budgets    | `HardwareCheck`: primitives, weighted fill, triangle size, coordinate range, texture size, display sizes (report or enforce)                                                                                  |
| Quad split           | `quadSplit: 'hardware'`: the GPU's own diagonal                                                                                                                                                               |
| Video memory         | `VramLayout` places pictures, textures and color tables by the era's rules; `PolyConsole` draws through 1 MiB of it                                                                                           |
| Color tables in VRAM | Written between primitives, seen by the next (color cycling); the mask bit; fill and copy                                                                                                                     |
| Sound unit           | 24 voices, block ADPCM in 512 KiB, pitch, envelope, integer reverb and mixer, 735 samples a frame, streamed by web's `PcmStreamSink` (`SpuPcmSource`); sequenced music (`SpuSequencer`, `readSeq`, `readVab`) |

Not modelled: the CPU and its timing (a frame that draws too much is reported or cut, not
slowed), the geometry coprocessor's other registers and flags, the GPU's command FIFO and
its timing, texture cache stalls, interlaced output, the CD drive and streamed audio, and
the sound unit's own reverb program and noise generator (poly's reverb is its own design).

poly draws in software only: there is no WebGL backend as render2d has `StageGl`. On a
recent laptop a busy 2D frame of the era (about 800 16 x 16 sprites, up to 340 of them
semi-transparent, at 320 x 240) takes 1–2 ms to draw and convert to RGBA; with the CPU
slowed six times in Chrome's tools, about 13 ms, so slow phones are the first limit.
For 2D games, `TileLayer2d` draws tile backgrounds and `GridMap` answers tile collision and
lines of sight. `core/world2d` has boxes of any shape, fast moves and a following camera.

Color cycling (water, lava, lights) changes a color table, not the texels. Textures may
share one `clut` array: writing into it changes all of them. Through `PolyConsole`,
`VramLayout` gives textures that share a table one place in video memory, and `gpu.write`
to that row changes them all from the next primitive on.
[`examples/poly-color-cycle.mjs`](examples/poly-color-cycle.mjs) does both and checks that
they draw the same pixels.

### `@rosie-engine/quad`: drawing with quads (experimental)

Not every 32-bit console drew triangles. This package is the other kind, which
stretched a whole texture over four corners, line by line, with no texture coordinates, and
had a second chip for background planes ([docs/PLAN-quad.md](docs/PLAN-quad.md), in Chinese).

Saffron Run (`demos/saffron-run`, `npm run build:saffron`) is a race built on it. The desert
is one rotation plane that repeats to the horizon, the sky and the text are scroll planes,
and the skiff, gates and rocks are quads. Its hardware panel turns every layer on and off and
shows the limits; its music and effects run on the sound unit. The bot's run gives the same
pixels and the same sound samples in Node, Chromium, Firefox and WebKit.

| Being played                                                                                                           | A dust devil                                                                                                                   | The evening                                                                                                             |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| <img src="docs/media/saffron-run-play.png" alt="Saffron Run being played: a sand skiff on a desert trail" width="256"> | <img src="docs/media/saffron-run-1.png" alt="Saffron Run: the desert shows through a dust devil beside the trail" width="256"> | <img src="docs/media/saffron-run-2.png" alt="Saffron Run: a gate late in the second lap, in evening light" width="256"> |

<img src="docs/media/quad-planes.png" alt="A wooden crate and a stone pillar with dithered shadows on a paved floor that runs to the horizon, two ridges of hills behind, and bands of see-through mist that pass in front of the crate and behind the pillar" width="480">

- `QuadProcessor` takes a frame's commands: textures at full size, stretched over a box or
  over any four corners (`sprite`, `scaled`, `quad`), and plain `polygon`, `outline` and
  `line`. Each can be half-transparent, half as bright or a shadow (`calc`), drawn at every
  other pixel (`mesh`), shaded by adding to the texture (`gouraud`), and clipped. Textures
  have colors of their own, a 16-color table, or numbers into the color memory, and must fit
  in 512 KiB (`QuadVram`).
- Pixels with numbers into the color memory choose one of four priorities, so a plane can
  pass between two sprites: above, the mist is in front of the crate and behind the pillar.
- `PlaneUnit` puts the sprites among up to four scroll planes and a rotation plane (or two
  rotation planes alone) by priority. Scroll planes 0 and 1 can be scaled and shifted row by
  row and column by column. `perspectivePlane` turns a rotation plane into a floor, as
  above. Layers can be mixed with what is behind them, have a color offset added, and be cut
  by two windows. `scripts/quad-planes.mjs` draws the picture.

<img src="docs/media/quad-scene.png" alt="A stepped stone shrine with four columns and a golden ball, among trees with dithered shadows, on a wide grass floor with a paved path" width="480">

- `QuadRenderer` draws a poly `Scene` with quads, one command a face: the same scene graph,
  shapes, lights and animation, with `QuadMesh` and `QuadSprite` for what has a texture.
  Each face takes a whole texture; `bakeTextures` (or `scripts/quad-textures.mjs`, from an
  OBJ model and a PNG) cuts a texture mapped by coordinates up into one per face. Light is
  added to the texture, so bright texels never go fully dark.
- `floorPlane` lays a rotation plane on the ground of the 3D scene, under the same camera:
  the grass above is one plane, not quads. `scripts/quad-scene.mjs` draws the picture;
  `bench/quad-scene.mjs` times a scene in quads and in triangles.

- `QuadConsole` is the two chips as a game's output. Its snapshots hold the planes' settings,
  the color memory, and the textures and maps with what is in them now, so a game can cycle
  colors or change a map in place and still be rewound. Blocks that did not change are shared
  from one snapshot to the next (`bench/quad-snapshot.mjs`).
- `quadViolations(console, QUAD_LIMITS_STRICT)` reports what the hardware could not have
  shown in a frame: too many commands or pixels, corners out of range, shading on palette
  colors, and planes that need more memory, or more reads of it, than there is. The budgets
  for commands and pixels are magnitudes from published figures, not measurements.

`@rosie-engine/quad/audio` is the sound unit, in an entry of its own:

- `QuadSound` has 32 slots and 512 KiB of sound memory. A slot plays a wave (8 or 16 bits,
  three kinds of loop) or noise, or moves the phase of another slot: FM, with any number of
  slots in a `SoundPatch`. Each has an envelope, a level, a pan, a slow vibrato and tremolo,
  and a send to the reverb. Given to a `QuadConsole`, it is in the console's snapshots.
- `sound.music` plays songs on the same slots, in the song format of poly's sequencer.
- `SoundMixer` makes 44.1 kHz stereo samples of the state, about 1 to 2 ms a frame with all
  slots busy (`bench/quad-audio.mjs`). `SoundPcmSource` streams them through web's
  `PcmStreamSink`, each note on its frame.

```js
const sound = new QuadSound();
sound.load('sine', sineWave());
sound.define('bell', [
  { wave: 'sine', ratio: 3.5, level: 24, out: 0, envelope: { fade: 30000 } },
  { wave: 'sine', by: 0, depth: 10, out: 6, envelope: { fade: 90000 } },
]);
sound.play('bell', { key: 72 });
```

#### What quad models of the hardware

| Part          | How quad models it                                                                                                                                                                                                                 |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Quads         | Whole textures drawn forward over four corners, line by line, with the extra pixels of slanted lines; half-transparency, shadow, mesh, additive gouraud                                                                            |
| Sprite memory | 512 KiB for commands and textures, filled as they are loaded; wrong sizes and too much throw                                                                                                                                       |
| Planes        | Four scroll planes and up to two rotation planes, with scroll, size and perspective per line, scroll per column, two windows, priorities, mixing and color offsets                                                                 |
| Sound         | 32 slots of samples, noise or FM, modulation depth in powers of two, levels in 0.375 dB steps, pan in 3 dB steps, the LFO's speeds and depths                                                                                      |
| Limits        | `quadViolations`: budgets, corner range, plane memory and its reads, reduction (checks only)                                                                                                                                       |
| Not modeled   | The sound unit's effect processor (the reverb is poly's) and its rate tables (envelopes take times), the LFO's other shapes, mosaic, bitmap planes, high-resolution modes, the memory's addresses and timing, the second processor |

<img src="docs/media/quad-compare.png" alt="Three distorted checkerboards, drawn by poly on the left and quad on the right: poly's bend along the diagonal between its two triangles, quad's curve smoothly, and the half-transparent one is stippled" width="384">

The same corners in poly (left) and quad (right). Two triangles break the texture along
their shared side; a quad bends it as a whole. A turned half-transparent quad is stippled,
because its lines overlap and mix some pixels twice. `scripts/quad-compare.mjs` draws the
picture; `bench/quad.mjs` times both.

## Where the line is

The engine provides mechanisms. Each game supplies its own content and rules:

- Game side: map and block formats, which rows to stream and when, scripted background
  writes, palettes and the system palette RGB table, which CHR region is in use, sound ids and
  what they mean, which events stop music, object behaviour, and HUD layout.
- Engine side: hardware-like state and rendering, deterministic stepping, recording, hashing,
  replay, and browser I/O.

## Tests

| Suite                                                                                                                                                                                      | Covers                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `extracted-modules`, `nes-video`, `oam-audio`                                                                                                                                              | core and nes modules with synthetic data                                                                                                                                                                                             |
| `nes-fidelity`, `nes-wide`, `nes-apu-synth`                                                                                                                                                | Greyscale, emphasis, line writes and CHR banks; wide NES pictures; the sound chip's synthesized channels, songs and seeking                                                                                                          |
| `world2d`                                                                                                                                                                                  | Box overlap and movement through tiles and ledges against a one-unit-at-a-time reference; falling bodies; camera regions, pans and shake                                                                                             |
| `virtual-hardware`                                                                                                                                                                         | end-to-end: a made-up game runs 600 frames; replay, snapshot/restore and a `Math.random` catch                                                                                                                                       |
| `engine-requests`, `realtime-driver`, `replay-tools`, `ppu-debug`, `tile-layer`, `existing-games`, `graphics-helpers`, `buttons`, `snapshot-version`, `entry-points`, `deterministic-math` | 0.2.0–0.13.0 APIs                                                                                                                                                                                                                    |
| `web`                                                                                                                                                                                      | the web package in Node, with fake Web Audio, DOM events and canvas                                                                                                                                                                  |
| `optimization`, `golden-output`                                                                                                                                                            | optimized paths against 240 hashes recorded before optimization                                                                                                                                                                      |
| `snes-video`, `snes-wide`, `snes-debug`, `snes-modes`, `snes-dsp`, `hardware-features`                                                                                                     | SNES video, wide pictures, debug views, direct color / EXTBG / HDMA mode switches, the DSP, windows; NES sprite-0 hit                                                                                                                |
| `snes-opt`, `snes-hires`, `snes-interlace`, `snes-sprites`                                                                                                                                 | Offset-per-tile against a per-pixel reference; hi-res and interlaced pictures; the sprite limits per line and which slivers are dropped                                                                                              |
| `snes-brr-encode`, `snes-dsp-song`                                                                                                                                                         | BRR encoding, WAV reading, the audio RAM budget and `rosie-brr`; songs and effects on the DSP, with seeks equal to continuous play                                                                                                   |
| `big-picture`                                                                                                                                                                              | Pictures up to 640x360 on both consoles                                                                                                                                                                                              |
| `replay-safety`                                                                                                                                                                            | exceptions in `step` and `present`, a game's own input fields in tape files, snapshots that share objects with the state                                                                                                             |
| `rewind`, `rollback`, `analog-input`                                                                                                                                                       | rewind and saved states; netplay peers on a simulated network; analog axes                                                                                                                                                           |
| `web-host`                                                                                                                                                                                 | save slots, debug overlay, sampled audio and echo, `broadcastLink`                                                                                                                                                                   |
| `web-pcm`                                                                                                                                                                                  | `PcmStreamSink` with fake Web Audio: streaming, seeks, clock drift, hidden pages; pixel aspect                                                                                                                                       |
| `render2d`                                                                                                                                                                                 | Stage commands, exact transforms, clipping, tilemaps, text, golden pictures, rewind and load                                                                                                                                         |
| `render2d-camera`                                                                                                                                                                          | World coordinates, visibility, parallax and wrap, big maps, tile queries, camera follow, replay                                                                                                                                      |
| `render2d-style`                                                                                                                                                                           | Each style rule checked and enforced, presets, flicker, a replayed NES-style run with no violations                                                                                                                                  |
| `render2d-style-limits`                                                                                                                                                                    | The style rules for hardware limits (sprites, tiles, palettes, layers, effects), reported and enforced; the STRICT presets                                                                                                           |
| `render2d-gl`                                                                                                                                                                              | `stage.frame()`, batching, dropped sprite rows, line pixels, `StageGl` against a recording WebGL2 stand-in                                                                                                                           |
| `render2d-palette`                                                                                                                                                                         | Palettes, indexed images and tilemaps, cell attributes, `colorsPerTile` and `subPalettes`, packs, the WebGL plan                                                                                                                     |
| `render2d-nes`, `render2d-snes`                                                                                                                                                            | `drawNesTo` / `drawSnesTo` against the console renderers over random PPU states, pixel for pixel                                                                                                                                     |
| `stage-to-nes`                                                                                                                                                                             | Random frames that keep to `STYLE_NES_STRICT` convert with `stageToNes`, and `PpuRenderer` draws the same pixels; the reasons for frames that cannot                                                                                 |
| `nes-assets`                                                                                                                                                                               | NES tiles and palettes as render2d assets, drawn on a Stage against `PpuRenderer`, pixel for pixel                                                                                                                                   |
| `render2d-sound`                                                                                                                                                                           | `StageOutput` with NES and SNES sound units: AudioSync, snapshots                                                                                                                                                                    |
| `render2d-windows`                                                                                                                                                                         | Every window combination against a reference; per-row spans; the colour window                                                                                                                                                       |
| `render2d-composite`                                                                                                                                                                       | Colour math, brightness, 5-bit precision and mosaic against a reference; errors; the GPU fallback                                                                                                                                    |
| `render2d-affine`                                                                                                                                                                          | Affine tilemaps against plain tilemaps and the SNES renderer's Mode 7; style rules; WebGL                                                                                                                                            |
| `render2d-lines`                                                                                                                                                                           | Per-line scroll, palette lines and backgrounds against row-by-row drawing; style rules; WebGL and its software fallback                                                                                                              |
| `render2d-output`                                                                                                                                                                          | NES and SNES pictures copied exactly, options, a Stage in a Stage, style rules, presenting again, GPU uploads                                                                                                                        |
| `render2d-assets`                                                                                                                                                                          | PNG decoding (every colour type, depth, filter, compression level), asset packs, style checks, `rosie-pack`                                                                                                                          |
| `poly`, `poly-2d`, `poly-effects`, `poly-divide`                                                                                                                                           | Integer geometry, the 15-bit rasterizer, scenes and the ordering table; lines, tiles and sprites; blending, lights, fog and the near plane; the table divide                                                                         |
| `poly-gpu`, `poly-vram`, `poly-vram-import`, `poly-color-cycle-example`                                                                                                                    | Drawing through video memory against direct drawing, pixel for pixel; texture and color table layout; TIM files; the color cycling example                                                                                           |
| `poly-limits`                                                                                                                                                                              | Each hardware limit reported, the check never changing a pixel, enforced limits                                                                                                                                                      |
| `poly-spu`, `poly-spu-sequencer`, `poly-spu-vab`                                                                                                                                           | ADPCM, envelopes, voices, reverb and mixing; sequenced music; SEQ and VAB files                                                                                                                                                      |
| `poly-tools`                                                                                                                                                                               | Fonts, silhouettes, mirrored figures, renderer options and skip counts, keyframe clips                                                                                                                                               |
| `quad-raster`, `quad-planes`, `quad-processor`, `quad-renderer`, `quad-console`, `quad-audio`                                                                                              | Quads over four corners; planes against a pixel-by-pixel reference; commands and texture memory; poly scenes in quads; snapshots, rewind and each hardware limit; FM against a formula, loops, envelopes, songs and the sound stream |
| `clean-source`                                                                                                                                                                             | the layout rules above                                                                                                                                                                                                               |

The NES example game adds sim, present, layer, golden-behaviour (16,000 frames) and
snapshot-compatibility (a saved 0.9.1 snapshot) suites. The SNES example adds a bot that
plays to the ending and golden behaviour (6,000 frames).

`npm test` also compares the built API with `api/*.api.md` (see Stability).

Measured (Node 20, `npm run bench`): a full-frame `PpuRenderer.render` with scrolling and 64
sprites takes 0.32 ms, about 2% of a 60 Hz frame. A 30-minute session of the example game
keeps about 1.8 MB of tape and hashes (`InputLog`, `HashLog`: about 13 bytes a frame), and
re-verifying it takes about 2.5 s of work, which `startVerify()` spreads across frames.

Measured in a desktop Chromium browser (example game, 1,644 animation frames of play on a
120 Hz display): the whole animation-frame callback (input, step, present, render, canvas
draw) takes 0.30 ms median, 1.7 ms at p95, 2.2 ms at p99 and 6.6 ms at most, with none over
8 ms. The JS heap is 4.6 MB. This is one machine, measured by hand rather than in CI.

Not verified: real touch phones, real gamepads (the web package is tested against fakes),
and low-end devices.

## Stability

The packages are in two tiers:

| Package                  | Tier      | Status                                                                                                                          |
| ------------------------ | --------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `@rosie-engine/core`     | Primary   | Mostly stable. Experimental: `RollbackSession`, `Animation`, `LruCache`, `MusicLoop`, `SoundArbiter`, `MaskedTileLookup`        |
| `@rosie-engine/nes`      | Primary   | Mostly stable. Experimental: debug views, observations, sprite and CHR atlases, `SheetRenderer`, `NesSpriteRaster`, `NesAssets` |
| `@rosie-engine/web`      | Primary   | Mostly stable. Experimental: `BroadcastLink`, `DebugOverlay`, `SaveSlots`                                                       |
| `@rosie-engine/snes`     | Extension | Experimental as a whole: one game (Saltwind Saga) so far                                                                        |
| `@rosie-engine/render2d` | Extension | Experimental as a whole: one game (Glowmoth Hollow) so far                                                                      |
| `@rosie-engine/poly`     | Extension | Experimental as a whole: demos only                                                                                             |
| `@rosie-engine/quad`     | Extension | Experimental and started: quads, background planes, 3D, snapshots and limits, with a sound unit and one demo                    |

The primary tier is what the engine promises: the deterministic loop, replay and
verification, and the virtual NES, all checked by golden tapes. The extensions are tested
too, but their APIs may still change.

The reports in `api/` (one per entry point) list every export with its declaration and one
of three labels:

- **stable**: kept compatible within a major version.
- **experimental**: may change in a minor version; the CHANGELOG says how.
- **deprecated**: kept for existing games, marked `@deprecated` with what to use instead.

A module becomes stable when games or demos use it in more than one place, its tests cover
it, and its API has not had a breaking change for at least one minor version.

The reports are generated (`npm run api`) and checked by `npm test`, so an API change is
always a reviewed diff. Snapshots carry a `version`; older ones keep restoring and newer
ones are refused with a clear error.

## Using it in another repository

The packages are not on npm, so a game takes a copy of the ones it uses.

1. Copy `tsconfig.base.json` to the repository's root (every package extends it), and into
   its `packages/`: `packages/core`, the output's package, and `packages/web` for a browser
   host. `nes` and `snes` also need `packages/render2d` to build, though a game that does not
   import their `/render2d` entry does not bundle it. `quad` also needs `packages/poly`.
   Add the copies to the root `workspaces`, and to the game's dependencies at the same version.
2. Let the game's tsconfig extend `tsconfig.base.json` too, with the packages as project
   references so `tsc -b` builds them first. TypeScript 5.8 is the version used here.
3. Import by package name only. Bundlers resolve the workspace symlinks without alias config.
4. Test the game with its own golden tapes (`games/lumen-spire/test` shows how). The engine's
   suites in `tests/` need this whole repository, so run them here.

Updating: replace the `packages/*` folders with the newer copy, follow the CHANGELOG's
migration notes, and run the game's regression and replay suites. Do not re-record replay
tapes to make an update pass. `decodeTape` reads older tape formats.

## Next steps

- Frame time and memory measurements in CI. The browser run checks the pictures only.
- On evidence from a game: changes in the middle of a scanline, a mapper's IRQ counter, and
  running `step` in a Worker.

## Licence

Everything in this repository, the engine, the example games and the demos with their art
and music, is under the [MIT licence](LICENSE).

ROSIE is an independent project, not affiliated with, endorsed by or sponsored by Nintendo,
Sony or any other console maker. NES, SNES and other product names are trademarks of their
owners and are used here only to describe the hardware the engine models. The repository
contains no console firmware, commercial game code or game data.
