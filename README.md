# ROSIE — Retro Online Sprite Interactive Engine

`@rosie-engine/core`, `@rosie-engine/nes`, `@rosie-engine/snes`, `@rosie-engine/web`, `@rosie-engine/render2d`. Rosie for short; called
retro-engine (`@retro-engine/*`) before 0.13.0.

A small engine for deterministic browser games: NES- and SNES-style through virtual consoles, or free 2D through `render2d`. A game is a pure step function
plus a presenter that writes to a virtual console. The engine runs it in real time, records
every frame's input, and can prove a session replays identically. Nothing here contains game
code or game data. The engine tests use synthetic data only.

Current version: **0.14.0**

License: the engine packages (`packages/core`, `packages/nes`, `packages/snes`, `packages/web`, `packages/render2d`) are MIT; see
the `LICENSE` file in each. The example games in `games/lumen-spire`, `games/saltwind-saga` and `games/glowmoth-hollow` are not covered by it. `CHANGELOG.md` lists every change and migration note.

```sh
npm install        # links the workspace packages
npm test           # tsc -b, every engine and game suite in parallel, API check
npm run check      # lint + test + format check
npm run check:fast # the same without the golden tapes, for quick checks while working
npm run coverage   # c8 with thresholds (95% lines, 90% branches, 90% functions)
npm run bench      # synthetic benchmark (Node)
npm run build:game # example game → games/lumen-spire/dist-web/index.html
npm run build:saltwind # SNES example → games/saltwind-saga/dist-web/index.html
npm run build:glowmoth # render2d example → games/glowmoth-hollow/dist-web/index.html
npm run build:wide-demo # wide picture demo → demos/wide-picture/dist-web/index.html
npm run golden:game    # re-record Lumen Spire's golden behaviour (after a deliberate change)
npm run golden:saltwind # the same for Saltwind Saga
npm run golden:glowmoth # the same for Glowmoth Hollow
```

## Layout

```
package.json            npm workspaces: packages/core, packages/nes, packages/snes, packages/web, packages/render2d, games/*
tsconfig.base.json      shared strict compiler options
tsconfig.json           solution file: project references (tsc -b)
packages/
  core/                 @rosie-engine/core — no dependencies
  nes/                  @rosie-engine/nes  — depends on core
  snes/                 @rosie-engine/snes — depends on core (experimental)
  web/                  @rosie-engine/web  — browser host pieces for any console; depends on core
  render2d/             @rosie-engine/render2d — general 2D software renderer; depends on core (experimental)
games/lumen-spire/      NES example game built on the engine (see its README)
games/saltwind-saga/    SNES example: an original JRPG demo (see its README)
games/glowmoth-hollow/  render2d example: an original platformer in STYLE_NES_LOOSE (see its README)
demos/wide-picture/     wide and tall pictures on NES and SNES
spikes/poly-phase0/     3D plan Phase 0 spike (not a package; see its RESULTS.md)
spikes/render2d-phase0/ render2d plan Phase 0 spike (not a package; see its RESULTS.md)
tests/                  engine suites; import only by package name
bench/                  benchmark; imports only by package name
```

Each package has `src/index.ts` as its only public entry. It builds to `dist/` as plain
ES2020 JavaScript with declarations; no source maps, since the output reads almost line for
line like the source. Published sizes (packed, 0.14.0): core 39 kB, nes 33 kB, snes 24 kB, web 12 kB, render2d 25 kB.

Rules, each enforced by a check:

| Rule                                                                            | Enforced by                                                              |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `core` imports no package; `nes`, `snes`, `web` and `render2d` import only core | `clean-source.test.mjs`, ESLint, and the packages' declared dependencies |
| Relative imports stay inside their package                                      | `clean-source.test.mjs`, ESLint                                          |
| Every source file is exported from its `index.ts`                               | `clean-source.test.mjs`                                                  |
| No ROM address annotations (`$XXXX`)                                            | `clean-source.test.mjs`                                                  |
| Tests and benchmark use the public API only                                     | all imports are by package name                                          |

## How a game uses the engine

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

`games/lumen-spire/src/host/main.ts` is a complete host in about 150 lines.

### Determinism rules

A run must replay identically on any machine and in any browser (replays, Verify, golden
tapes, and later networking all depend on it). In `init`, `step`, `snapshot`, `restore` and
everything they call:

- No `Math.random`: keep a generator in the state, seeded from the run's start.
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

| Area             | Modules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Running a game   | `GameHarness` (the `GameModule` interface: optional async `prepare`, `init` from a start that is any plain data, optional `restore` (without it, restoring re-simulates the tape); a harness that steps, presents, records the tape and snapshots; `GameHarness.create`, `prepareGame`; `RealtimeDriver` for wall-clock frames, with `onFrame` and `attach`; `rewindTo` an earlier frame; `replayHashes`, `firstDivergence`), `FixedFrameClock`, `FrameScheduler`, `CycleBudget`                                                                                                                                                                                                   |
| Replay & testing | `ReplaySession` (live session with per-frame hashes (`hashAt`), run snapshots, `verify()` and incremental `startVerify()`, watching the last run at 1-8x, `playTape()` for loaded tapes, `rewind(frames)`, `saveState()` / `loadState()`), `TapeFile` (`encodeTape` / `decodeTape`: versioned, run-length encoded tapes for `FrameInput` (v2) or any plain-data input and start (v3, with validators); old formats still read), `BehaviorRecorder` (`recordBehavior`, `firstBehaviorDifference`, `fnv32`), `StateHash` (canonical hash of plain data; rejects anything that would not survive a snapshot), `CompactLog` (`InputLog`, `HashLog`: per-frame records in typed arrays) |
| Netplay          | `RollbackSession` (experimental): rollback netplay for 2-8 players over any transport: input delay, prediction, rollback, waiting for slow peers, resending until acknowledged, state hash checks (`onDesync`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Input            | `FrameInput` (held buttons, in-frame edges and host commands: lossless, so a press-and-release within one frame survives), `InputMapper` (physical ids → buttons, `sampleFrame()`), `buttonSet` (read input by name: `held`, `pressed`, `released`, `axis`; `NES_PAD` in nes), `HeldInput`                                                                                                                                                                                                                                                                                                                                                                                         |
| Objects & state  | `ObjectTable` (typed-array table, one array per field), `SlotPool`, `BoundedEventQueue`, `LruCache`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Motion & display | `Animation`; retro: `ScrollCamera`, `MaskedTileLookup`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Audio logic      | `AudioSink` (the playback interface any console's audio drives), `MusicLoop`; retro: `SoundArbiter` (one effect voice with priority and channel ownership)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

| Output | `RasterOutput` (a picture of any size as RGBA) and `SnapshottableOutput`: what a console offers hosts and the harness, so hosts draw any console the same way |

**`@rosie-engine/core/retro`**: helpers that model retro hardware and original-game
behaviour: `ScrollCamera` (fixed-point travel, 16-bit wrap), `CycleBudget` and
`FrameScheduler` (slowdown and lag frames), `MaskedTileLookup`, `SoundArbiter`. The main
entry re-exports them throughout 1.x; import them from `core/retro`. The main entry is
planned to drop them in 2.0.

### `@rosie-engine/nes`: virtual NES hardware

| Area            | Modules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Virtual console | `NesConsole` (video + audio + renderer as one output; `spriteLimit`), `VirtualPpu` (CHR, nametables with every mirroring mode, palette RAM, OAM, scroll, `setScrollSplits`), `TileLayer` (the background in tile coordinates on the 64x60 plane: `set`/`get`, `setRow`, `setColumn`, `fill`, `drawMap`, `drawBlock` metatiles, `setPalette`/`fillPalette`; wraps and packs attributes for you), `SpriteList` (sprites and metasprites by screen position and named flips), `setTile`/`tilePixel` (tile graphics drawn as text), `setPalettes` (palettes by name), `PpuRenderer`, `VirtualApu` (music and effect state; `AudioSync` sends changes to an `AudioSink`) |
| Video helpers   | `NesNametableLayout`, `NametableMemory`, `NesVramQueue`, `NesChrRam`, `NesPaletteRam`, `ChrTileAtlas`, `SpriteAtlas`, `SheetRenderer`, `NesSpriteRaster`, `NesOamBuilder`, `OamMemory`, `GraphicsPrimitives`                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Timing & input  | `NesFrameClock` (NTSC/PAL constants and frame counters), `NesController` (button bits, default bindings)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Debug views     | `PpuDebugViews`: nametable plane, pattern tables, palette RAM, scroll segments, sprite boxes and sprites per line, as RGBA buffers and plain data                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Testing         | `observeNesConsole`: one golden observation per frame (pixel hash, events, music, effect)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

Sprite-0 hit is reported after each render (`renderer.sprite0Hit`: where sprite 0 first met the
background), for ports that place a split there.

Not modelled: the sprite overflow flag, colour emphasis and greyscale,
mid-scanline register changes, and mapper features (bank switching, IRQ). Splits are per
scanline. The APU model holds commands, not waveforms.

### `@rosie-engine/snes`: virtual SNES hardware (experimental)

| Area            | Modules                                                                                                                                                                                                                                                                                                                                              |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Virtual console | `SnesConsole` (video + audio + renderer as one 256x224 output), `VirtualSnesPpu` (64 KiB VRAM in words, 256-color CGRAM, 128-sprite OAM via `setSprites`, BG modes 0/1/3/7, 8x8 and 16x16 BG tiles, map sizes up to 64x64, main/sub screens, color math, master brightness, mosaic, Mode 7 registers, `setHdma` per-scanline writes), `SnesRenderer` |
| Tiles & color   | `encodeTile`/`decodeTile`/`tilePixel` (2, 4 and 8 bpp planar), `mapEntry`/`readMapEntry`, `SnesTileBank` (deduplicates tiles, mirrored ones included), `sliceTiles`, `rgb15`/`toRgb15`/`rgb24`/`mixRgb15` (BGR555)                                                                                                                                   |
| Mode 7          | `mode7Words` (pack the 128x128 plane), `mode7Matrix` (rotate and zoom), `mode7Perspective` (a perspective floor as one matrix per line through HDMA)                                                                                                                                                                                                 |
| Sound & input   | `VirtualSnesAudio` (eight-voice command model; `AudioSync` from core plays it), `SNES_PAD`/`SNES_BUTTON` (12 buttons), `SNES_KEYBOARD`, `SNES_GAMEPAD`                                                                                                                                                                                               |

Windows: `ppu.window` holds two spans (moved per line through HDMA `target: 'window'`),
per-layer settings (enable, invert, or/and/xor/xnor), main and sub screen masks, and the
color window (`clip` to black, `prevent` math). Debug views: `drawSnesCgram`,
`drawSnesTiles`, `drawSnesBgMap` (the Mode 7 plane too), `snesSpriteBoxes`,
`snesSpritesPerLine`; `observeSnesConsole` makes golden observations like the NES one.

Not modelled: hi-res modes 5 and 6, offset-per-tile modes 2/4/6, interlace,
direct color, EXTBG. HDMA writes are plain data that apply from their line onward. Like
the NES APU, the sound unit holds commands, not waveforms.

### `@rosie-engine/web`: browser host pieces

| Module          | Purpose                                                                                                                                                                                                                                                                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ChipAudioSink` | An `AudioSink` on Web Audio: square, triangle, sawtooth, sine and noise voices, sampled instruments (loop, any pitch), an optional echo, and music channels muted by the sound unit; songs and effects are data from the game. It approximates NES and SNES sound but emulates neither. Silent until `unlock()` is called from a user gesture |
| `bindInput`     | Keyboard, on-screen touch buttons and the first gamepad → an `InputMapper`. It releases everything on focus loss or when a gamepad is unplugged. `STANDARD_GAMEPAD` maps the W3C standard layout                                                                                                                                              |
| `ConsoleCanvas` | Draws any `RasterOutput` (`NesConsole`, or another console of any size) on a 2D canvas with one reused `ImageData`; `fitCanvas` sizes the canvas. `NesCanvas` is the deprecated old name                                                                                                                                                      |
| `runFrameLoop`  | `requestAnimationFrame` loop; one throwing frame is reported and the loop continues                                                                                                                                                                                                                                                           |
| `SaveSlots`     | Named saves (e.g. `ReplaySession.saveState()`) in localStorage with their time; `save` returns false instead of throwing when storage is off or full                                                                                                                                                                                          |
| `DebugOverlay`  | A panel over any game run by a `ReplaySession`: frame, hash, fps, work time, record size, rewind range, replay progress; a key toggles it and a dropped tape file goes to the host                                                                                                                                                            |
| `broadcastLink` | A BroadcastChannel link between tabs of one browser, enough to play a `RollbackSession` between two tabs                                                                                                                                                                                                                                      |

### `@rosie-engine/render2d`: general 2D renderer (experimental)

A software renderer for games that do not want a virtual console's limits: any picture up to
1280x720, drawn the same on every engine (see `docs/PLAN-render2d.md`).

| Module                                                             | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Stage`                                                            | A `RasterOutput` drawn from scratch each frame: `begin(background)`, then `image` (flips, alpha, tint, rotation in `ANGLE_UNITS` and 8.8 scale about the centre), `tilemap` (scroll, `parallax`, `wrap` on both axes, one or none; only the visible part is drawn), `rect`, `line`, `text`, `clip`, by layer                                                                                                                                                                                 |
| `Image2d`                                                          | Packed RGBA pixels (`rgba`), `frame`/`frames` for sprite sheets, `fromRgba` for decoded images; `tileset` and `tileMap` for tilemaps                                                                                                                                                                                                                                                                                                                                                         |
| `BitmapFont`                                                       | Fixed-width glyphs from a grid of cells; `measure`, newlines                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `Camera2d`, `camera2d`, `followCamera`                             | A camera as integer data in the game's state: follows a target with a dead zone, lerp and world bounds; `stage.view(camera.x, camera.y)` then draws in world coordinates, and `visible` skips what is off screen                                                                                                                                                                                                                                                                             |
| `tileAt`, `setTile`                                                | Read and change a tile map in `step` (collisions, doors, breakable blocks)                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `Style`, `STYLE_NES`, `STYLE_SNES`, `STYLE_NES_LOOSE`              | Optional retro rules for a Stage (`new Stage(256, 240, STYLE_NES)`; the NES presets and `NES_COLORS` come from `@rosie-engine/nes/render2d`, the SNES ones from `@rosie-engine/snes/render2d`): resolution, palette, rotation, scale, alpha levels, sprites per line (with flicker), tile size; each `'check'` (report) or `'enforce'` (apply). `stage.violations` lists what broke a rule this frame; `checkOnly` turns a preset into reports; `styleReport` gives lines for `DebugOverlay` |
| `nesTileset`, `chrTileset`, `tileFrame`, `nesPalette`              | NES art as render2d assets (`@rosie-engine/nes/render2d`): a PPU game's tile rows, CHR bytes and `PaletteSet` become a tileset and a 32-colour `Palette`, drawn on a Stage with PpuRenderer's pixels; no art is redrawn                                                                                                                                                                                                                                                                      |
| `AssetPack`                                                        | A game's images, frames, groups, fonts and tilesets in one `.r2d` file, read in `prepare` with `AssetPack.decode`; no PNG decoding at run time                                                                                                                                                                                                                                                                                                                                               |
| `buildAssetPack`, `rosie-pack`                                     | Build a pack from PNG files and a JSON spec, with style checks per frame, tile or glyph (`colorsPerSprite`, `tileSize`, `alpha: "binary"`, `palette`) that name the image and place; the command fails the build on a problem unless `--warn`                                                                                                                                                                                                                                                |
| `Palette`, `IndexedImage`, `tileAttr`                              | Indexed art drawn through a palette chosen at draw time: palette cycling, recolouring, sub-palettes (`paletteOffset`); tile maps with per-cell palette numbers, flips and a front bit (`frontLayer`), as on a console                                                                                                                                                                                                                                                                        |
| `drawNesTo` / `drawSnesTo`, `useNesRender2d` (`/render2d` entries) | The console picture as Stage commands, pixel for pixel the same as the console renderer; `useNesRender2d` / `useSnesRender2d` render through it. A separate entry, so games that skip it do not bundle render2d                                                                                                                                                                                                                                                                              |
| `StageOutput`                                                      | A Stage plus a sound unit (`VirtualApu` / `VirtualSnesAudio`) for render2d games: sound in snapshots, played with `AudioSync`                                                                                                                                                                                                                                                                                                                                                                |
| `windowSpans`, `window`, `colorWindow`                             | Two column spans per row that hide commands (or/and/xor/xnor) and clip or stop colour math                                                                                                                                                                                                                                                                                                                                                                                                   |
| `composite`, `screen`, `math`, `mosaic`                            | Colour math against a sub screen or fixed colour, master brightness (per row too), mosaic; SNES precision with `bits: 5`                                                                                                                                                                                                                                                                                                                                                                     |
| `affine`, `affineLines` (tilemaps)                                 | Turned, scaled and perspective tile maps with the SNES's Mode 7 integer steps                                                                                                                                                                                                                                                                                                                                                                                                                |
| `lineScrollX`, `paletteLines`, `lineBackground`                    | Per-line effects as data: scroll per picture row (status bars, wavy water, parallax bands), palette changes from a row down, a background colour per row (gradients)                                                                                                                                                                                                                                                                                                                         |
| `stage.output`                                                     | Draws another `RasterOutput` (a `NesConsole`, a `SnesConsole`, another Stage) as an image with the usual options: a console picture as one layer of a bigger scene, scaled, faded or under a HUD. Not a sprite unless `sprite: true`                                                                                                                                                                                                                                                         |
| `StageGl`                                                          | Optional WebGL2 backend for big pictures and many images: `StageGl.create(canvas)?.draw(stage)` instead of drawing `stage` on a 2D canvas. Same game, state and replays; pixels can differ slightly from the software renderer (blends by one level, rotated edges), so golden tests use software. `refresh(image or map)` after changing one; `demos/render2d-webgl` compares the two                                                                                                       |
| `decodePng`                                                        | A PNG decoder in plain TypeScript (every colour type and bit depth, tRNS; not interlaced): no colour management, so the same pixels everywhere                                                                                                                                                                                                                                                                                                                                               |

Every input is an integer and all maths is integer, so golden picture tests can compare
hashes across engines. A Stage keeps nothing between frames and needs no snapshot:
`ReplaySession` (rewind, `loadState`) and `RollbackSession` present again after going back.
Retro looks are optional style rules on a Stage (above); the build step checks assets'
colours per sprite and tile sizes.

## Where the line is

The engine provides mechanisms. Each game supplies its own content and rules:

- Game side: map and block formats, which rows to stream and when, scripted background
  writes, palettes and the system palette RGB table, which CHR region is in use, sound ids and
  what they mean, which events stop music, object behaviour, and HUD layout.
- Engine side: hardware-like state and rendering, deterministic stepping, recording, hashing,
  replay, and browser I/O.

## Tests

| Suite                                                                                                                                                                                      | Covers                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `extracted-modules`, `nes-video`, `oam-audio`                                                                                                                                              | core and nes modules with synthetic data                                                                                |
| `virtual-hardware`                                                                                                                                                                         | end-to-end: a made-up game runs 600 frames; replay, snapshot/restore and a `Math.random` catch                          |
| `engine-requests`, `realtime-driver`, `replay-tools`, `ppu-debug`, `tile-layer`, `existing-games`, `graphics-helpers`, `buttons`, `snapshot-version`, `entry-points`, `deterministic-math` | 0.2.0–0.13.0 APIs                                                                                                       |
| `web`                                                                                                                                                                                      | the web package in Node, with fake Web Audio, DOM events and canvas                                                     |
| `optimization`, `golden-output`                                                                                                                                                            | optimized paths against 240 hashes recorded before optimization                                                         |
| `snes-video`, `snes-wide`, `snes-debug`, `hardware-features`                                                                                                                               | SNES video, wide pictures, debug views, windows; NES sprite-0 hit                                                       |
| `rewind`, `rollback`, `analog-input`                                                                                                                                                       | rewind and saved states; netplay peers on a simulated network; analog axes                                              |
| `web-host`                                                                                                                                                                                 | save slots, debug overlay, sampled audio and echo, `broadcastLink`                                                      |
| `render2d`                                                                                                                                                                                 | Stage commands, exact transforms, clipping, tilemaps, text, golden pictures, rewind and load                            |
| `render2d-camera`                                                                                                                                                                          | World coordinates, visibility, parallax and wrap, big maps, tile queries, camera follow, replay                         |
| `render2d-style`                                                                                                                                                                           | Each style rule checked and enforced, presets, flicker, a replayed NES-style run with no violations                     |
| `render2d-gl`                                                                                                                                                                              | `stage.frame()`, batching, dropped sprite rows, line pixels, `StageGl` against a recording WebGL2 stand-in              |
| `render2d-palette`                                                                                                                                                                         | Palettes, indexed images and tilemaps, cell attributes, `colorsPerTile` and `subPalettes`, packs, the WebGL plan        |
| `render2d-nes`, `render2d-snes`                                                                                                                                                            | `drawNesTo` / `drawSnesTo` against the console renderers over random PPU states, pixel for pixel                        |
| `render2d-sound`                                                                                                                                                                           | `StageOutput` with NES and SNES sound units: AudioSync, snapshots                                                       |
| `render2d-windows`                                                                                                                                                                         | Every window combination against a reference; per-row spans; the colour window                                          |
| `render2d-composite`                                                                                                                                                                       | Colour math, brightness, 5-bit precision and mosaic against a reference; errors; the GPU fallback                       |
| `render2d-affine`                                                                                                                                                                          | Affine tilemaps against plain tilemaps and the SNES renderer's Mode 7; style rules; WebGL                               |
| `render2d-lines`                                                                                                                                                                           | Per-line scroll, palette lines and backgrounds against row-by-row drawing; style rules; WebGL and its software fallback |
| `render2d-output`                                                                                                                                                                          | NES and SNES pictures copied exactly, options, a Stage in a Stage, style rules, presenting again, GPU uploads           |
| `render2d-assets`                                                                                                                                                                          | PNG decoding (every colour type, depth, filter, compression level), asset packs, style checks, `rosie-pack`             |
| `clean-source`                                                                                                                                                                             | the layout rules above                                                                                                  |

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

`api/core.api.md`, `api/core-retro.api.md`, `api/core-lint.api.md`, `api/nes.api.md` and `api/web.api.md` list every export with its
declaration and one of three labels:

- **stable**: kept compatible within a major version.
- **experimental**: may change in a minor version; the CHANGELOG says how.
- **deprecated**: kept for existing games, marked `@deprecated` with what to use instead.

The reports are generated (`npm run api`) and checked by `npm test`, so an API change is
always a reviewed diff. Snapshots carry a `version`; older ones keep restoring and newer
ones are refused with a clear error.

## Using it in another repository

1. Copy `packages/core`, `packages/nes` and (for a browser host) `packages/web` into the
   repository's `packages/`. Add them to the root `workspaces`, and add them as dependencies at
   the same version.
2. Add the packages as project references in the game's tsconfig so `tsc -b` builds them
   first.
3. Import by package name only. Bundlers resolve the workspace symlinks without alias config.
4. Copy `tests/` too, so the engine suites and golden hashes keep running in CI.

Updating: replace the `packages/*` folders with the newer copy, follow the CHANGELOG's
migration notes, and run the game's regression and replay suites. Do not re-record replay
tapes to make an update pass. `decodeTape` reads older tape formats.

Instructions to hand to a game's developer (game-agnostic, with `<...>` placeholders):
`docs/UPGRADE-0.1-to-0.6.md` and `docs/UPGRADE-0.6-to-0.13.md` (step-by-step upgrades),
`docs/PILOT-core-api.md` (a test-only pilot of the core replay API for a game that drives
its own loop and replay) and `docs/PILOT-round-2.md` (rerunning that pilot on a newer
engine, against the first round's findings).

## Next steps

- Move the packages to their own repository and publish versioned releases. The example game
  is the second consumer, so the API has been used by two games.
- Browser measurements (frame time, memory) in CI.
- On evidence from a game: sprite-0 hit and overflow, mid-scanline effects, APU waveform
  synthesis, mapper IRQ, and running `step` in a Worker.
