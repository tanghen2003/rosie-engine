<p align="center"><img src="docs/assets/logo.svg" alt="ROSIE: deterministic retro engine" width="458"></p>

<p align="center">
  <b>Retro Online Sprite Interactive Engine</b><br>
  A TypeScript engine for browser games that replay exactly, frame for frame, on any machine.
</p>

<p align="center">
  <a href="https://github.com/tanghen2003/rosie-engine/actions/workflows/ci.yml"><img alt="CI status" src="https://github.com/tanghen2003/rosie-engine/actions/workflows/ci.yml/badge.svg"></a>
  <img alt="version 0.18.1" src="https://img.shields.io/badge/version-0.18.1-e0405a">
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

> **Status: 0.x, experimental.** The packages are on npm as `@rosie-engine/*`
> ([how to use them](#using-it-in-another-repository)). Minor versions may change the API;
> [Stability](#stability) says which parts are settled.
> It is developed in spare time, with no fixed schedule: issues and pull requests are read,
> but may not get an answer or a fix.

|                            [Lumen Spire](games/lumen-spire)                            |                            [Saltwind Saga](games/saltwind-saga)                            |                            [Glowmoth Hollow](games/glowmoth-hollow)                            |                                               [Firefly Night](games/firefly-night)                                               |
| :------------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------------: | :--------------------------------------------------------------------------------------------: | :------------------------------------------------------------------------------------------------------------------------------: |
| <img src="docs/media/lumen-spire-play.png" alt="Lumen Spire being played" width="256"> | <img src="docs/media/saltwind-saga-play.png" alt="Saltwind Saga being played" width="256"> | <img src="docs/media/glowmoth-hollow-play.png" alt="Glowmoth Hollow being played" width="256"> | <img src="docs/media/firefly-night-play.png" alt="Firefly Night at dawn: fireflies take turns on crowded scanlines" width="256"> |
|                     Virtual NES: one-way ledges, a rising darkness                     |                   Virtual SNES: Mode 7 title, towns, speed-gauge battles                   |                render2d with `STYLE_NES_LOOSE`: parallax, a camera, checkpoints                |                                Virtual NES with its limits on: flicker, slowdown, palette blocks                                 |

Every picture above was rendered headless in Node from a bot's recorded input
(`npm run media`), so it is the same on every run. The four games are original and ship
with the repository as working examples.

**[Play them in the browser](https://tanghen2003.github.io/rosie-engine/)**: every game and demo, with nothing to install.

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
  SNES exception: [mosaic with mid-block HDMA](docs/packages/render2d.md)).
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
flowchart TB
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
  OUTPUT["Output<br/>NesConsole, SnesConsole,<br/>Stage, PolyConsole,<br/>QuadConsole"]

  IN -->|FrameInput| TAPE --> STEP --> STATE --> PRESENT --> OUTPUT -->|RGBA, sound| OUT
  STATE --> HASH
```

Because `step` sees nothing but the state and the frame's input, the tape alone rebuilds
every state. The engine builds its tools on that: **Verify** replays the tape and compares
hashes, **rewind** and **save states** restore a snapshot and present again, **golden tapes**
pin a game's behaviour in CI, and **rollback netplay** re-simulates frames when a late input
arrives.

The packages (`@rosie-engine/*`) form layers, and a test checks every import:

```mermaid
flowchart BT
  core["core<br/>loop, input, replay, netplay"]
  render2d["render2d<br/>2D Stage, style rules, WebGL"]
  nes["nes<br/>virtual NES"]
  snes["snes<br/>virtual SNES"]
  poly["poly<br/>32-bit style 3D"]
  quad["quad<br/>32-bit style quads and planes"]
  web["web<br/>browser host pieces"]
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

[Firefly Night](games/firefly-night) is a catching game that keeps the console's limits on and
gets busier until it runs into each of them: 8 sprites per scanline and 64 in OAM, flicker,
slowdown, one palette per 16x16 block, scroll splits, two nametables of VRAM and one
sound-effect voice. A panel beside the screen shows what the hardware is doing and can switch
the limits off; the switches are recorded in the tape like any input, so replays and Verify
show them on the same frame. Its README explains each limit and how it is modelled.

### 32-bit demos

`poly` draws 3D in triangles the way the era did, and `quad` stretches whole textures over four
corners among scrolling and rotating planes. These demos are built on them (each demo's README
has it in motion):

|                             [Harbor Night](demos/harbor-night)                              |                                  [Lantern Duel](demos/lantern-duel)                                  |                                        [Cinder Tide](demos/cinder-tide)                                        |                                               [Moonlit Gallery](demos/moonlit-gallery)                                               |                                                [Saffron Run](demos/saffron-run)                                                |
| :-----------------------------------------------------------------------------------------: | :--------------------------------------------------------------------------------------------------: | :------------------------------------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------------------------------------------------------: | :----------------------------------------------------------------------------------------------------------------------------: |
| <img src="docs/media/harbor-night-1.png" alt="Harbor Night: lamps on the quay" width="200"> | <img src="docs/media/lantern-duel-1.png" alt="Lantern Duel: a fireball and a hit spark" width="200"> | <img src="docs/media/cinder-tide-1.png" alt="Cinder Tide: the Spindle, a turned 256-color sprite" width="200"> | <img src="docs/media/moonlit-gallery-1.png" alt="Moonlit Gallery: no depth buffer, crossed slabs drawn in bucket order" width="200"> | <img src="docs/media/saffron-run-1.png" alt="Saffron Run: the desert shows through a dust devil beside the trail" width="200"> |
|                                        poly: stealth                                        |                                            poly: fighting                                            |                                                poly: 2D shooter                                                |                                                           poly: 3D limits                                                            |                                                          quad: racing                                                          |

Smaller demos: [Era Rift](demos/era-rift) draws one game on the NES, the SNES and in 3D at
once, split by a rift you move; [Wide picture](demos/wide-picture) runs the NES at up to
640 x 360; [gpu-present](demos/gpu-present) and [render2d-webgl](demos/render2d-webgl)
compare showing pictures with WebGL2 against a 2D canvas. Each demo's README lists its
controls and layout.

## Commands

```sh
npm test              # tsc -b, every engine and game suite in parallel, API check
npm run check         # lint + test + format check
npm run check:fast    # the same without the golden tapes, for quick checks while working
npm run test:browsers # the golden tapes, Saffron Run and StageGl in Chromium, Firefox and WebKit (Playwright)
npm run coverage      # c8 with thresholds (95% lines, 90% branches, 90% functions)
npm run bench         # synthetic benchmark (Node)
npm run media         # re-render the README's screenshots and animations into docs/media
npm run site          # every game and demo, and a front page, into dist-site/ (the GitHub Pages site)
```

`npm run build:<name>` writes one game or demo as a single HTML page in its `dist-web/`:
`game` (Lumen Spire), `saltwind`, `glowmoth` and `firefly` for the games; `harbor`,
`lantern`, `cinder`, `moonlit`, `saffron`, `wide-demo`, `rift` and `gpu-present` for the
demos. `npm run golden:<game>` re-records a game's golden tapes after a deliberate change.

[CONTRIBUTING.md](CONTRIBUTING.md) has the repository layout, the layering rules each check
enforces, every test suite and the measured frame times.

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

Each package has a reference page with its modules, what it models and what it leaves out.

| Package                                               | What it is                                                                                                                                                                       | Tier      | Status                                                                                                                                     |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| [`@rosie-engine/core`](docs/packages/core.md)         | Game loop, input, replay and verification, rollback netplay, data structures; `core/retro` for retro hardware helpers, `core/world2d` for collision, platform bodies and cameras | Primary   | Mostly stable. Experimental: `RollbackSession`, `Animation`, `LruCache`, `MusicLoop`, `SoundArbiter`, `MaskedTileLookup`, `world2d`        |
| [`@rosie-engine/nes`](docs/packages/nes.md)           | Virtual NES: PPU with every mirroring mode, scroll splits, line writes and CHR banks; sound commands, and the 2A03 sound chip as PCM (`nes/apu`)                                 | Primary   | Mostly stable. Experimental: debug views, observations, sprite and CHR atlases, `SheetRenderer`, `NesSpriteRaster`, `NesAssets`, `nes/apu` |
| [`@rosie-engine/web`](docs/packages/web.md)           | Browser host pieces: Web Audio sinks, keyboard, touch and gamepad input, canvas, frame loop, save slots, debug overlay                                                           | Primary   | Mostly stable. Experimental: `BroadcastLink`, `DebugOverlay`, `SaveSlots`                                                                  |
| [`@rosie-engine/snes`](docs/packages/snes.md)         | Virtual SNES: BG modes 0-7, Mode 7, HDMA, windows, colour math, hi-res and interlace; the sound DSP with BRR samples (`snes/dsp`)                                                | Extension | Experimental as a whole: one game (Saltwind Saga) so far                                                                                   |
| [`@rosie-engine/render2d`](docs/packages/render2d.md) | A free 2D `Stage` up to 1280x720 with optional console style rules, asset packs and a WebGL2 backend; pixel-exact NES and SNES translations                                      | Extension | Experimental as a whole: one game (Glowmoth Hollow) so far                                                                                 |
| [`@rosie-engine/poly`](docs/packages/poly.md)         | 3D in the 32-bit console style: a scene graph like three.js, integer maths, an ordering table, the era's limits, video memory and sound unit                                     | Extension | Experimental as a whole: demos only                                                                                                        |
| [`@rosie-engine/quad`](docs/packages/quad.md)         | The other 32-bit way: whole textures over four corners, scroll and rotation planes, poly scenes in quads, a 32-slot FM and sample sound unit                                     | Extension | Experimental and started: one demo                                                                                                         |

The packages were called `@retro-engine/*` before 0.13.0. `CHANGELOG.md` lists every
change and migration note.

### Stability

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

## Where the line is

The engine provides mechanisms. Each game supplies its own content and rules:

- Game side: map and block formats, which rows to stream and when, scripted background
  writes, palettes and the system palette RGB table, which CHR region is in use, sound ids and
  what they mean, which events stop music, object behaviour, and HUD layout.
- Engine side: hardware-like state and rendering, deterministic stepping, recording, hashing,
  replay, and browser I/O.

## Using it in another repository

**From npm.** Install `core` and the packages the game draws and runs with, all at the same
version (each package depends on the exact version of the others):

```sh
npm install @rosie-engine/core @rosie-engine/render2d @rosie-engine/web
```

Each package's README on npm lists its entry points.

**From GitHub.** `core`, `render2d`, `nes`, `poly` and `quad` also install straight from
GitHub, without a registry: each release has a tag per package that holds only that
package, built (`scripts/release-git-tags.mjs` makes them). Its engine dependencies come
with it.

```sh
npm install "github:tanghen2003/rosie-engine#quad-v0.18.1"
```

**As a copy.** To build the engine with the game:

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

Updating: move every `@rosie-engine` package to the same newer version (or replace the
`packages/*` folders with the newer copy), follow the CHANGELOG's migration notes, and run
the game's regression and replay suites. Do not re-record replay tapes to make an update
pass. `decodeTape` reads older tape formats.

## Next steps

- Frame time and memory measurements in CI. The browser run checks the pictures only.
- On evidence from a game: changes in the middle of a scanline, a mapper's IRQ counter, and
  running `step` in a Worker.

## Licence

Everything in this repository, the engine, the example games and the demos with their art
and music, is under the [MIT licence](LICENSE).

ROSIE is an independent project, not affiliated with, endorsed by or sponsored by Nintendo,
Sony, Sega or any other console maker. NES, SNES and other product names are trademarks of their
owners and are used here only to describe the hardware the engine models. The repository
contains no console firmware, commercial game code or game data.
