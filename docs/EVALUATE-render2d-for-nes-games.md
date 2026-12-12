# Evaluate moving a 0.12 NES game to render2d, with no change to how it looks

An instruction for the developer (or coding agent) who maintains a game built on
retro-engine 0.12.0 that draws with the virtual NES (`NesConsole`, `VirtualPpu`,
`PpuRenderer`). It is game-agnostic: fill in every `<...>` placeholder before you hand it
over.

The task is an **evaluation**, not a migration. The deliverable is a report that says
whether the game can draw through `@rosie-engine/render2d` with every frame identical to
today, what it costs, and how far it is worth going. Code written during the evaluation
lives on a throwaway branch and is evidence for the report, not a change to ship.

There are three levels, each built on the one before:

| Level | What changes in the game                                                                        | Expected picture              |
| ----- | ----------------------------------------------------------------------------------------------- | ----------------------------- |
| A     | One line in the host: `useNesRender2d(console)`. The game still writes the PPU.                 | Identical (engine-tested)     |
| B     | `present` still writes the PPU; each frame `drawNesTo(nes, stage)` and render2d drawing on top. | Identical where nothing added |
| C     | Parts of `present` draw Stage commands directly from the game's existing tiles and palettes.    | Must be proven identical      |

---

## Instruction

You are evaluating `<GAME_NAME>` in `<GAME_REPO_PATH>`, a game on retro-engine 0.12.0, for
drawing through render2d with no visible change. The new engine copy is in
`<ENGINE_COPY_PATH>` (unpacked from the zip: `packages/core`, `packages/nes`,
`packages/render2d`, `packages/web`, `tests/`, `games/`, `docs/`, `CHANGELOG.md`,
`README.md`). Engine version 0.14.0 plus the changes under "Unreleased" in `CHANGELOG.md`.

Read first, in the engine copy:

- `README.md`: the render2d and `@rosie-engine/nes/render2d` sections.
- `docs/PLAN-render2d.md` (Traditional Chinese): what render2d is and how the NES
  translation was proven.
- `packages/nes/src/NesStage.ts` (header comment): how a PPU frame becomes Stage commands.
- `packages/nes/src/NesAssets.ts`: `nesTileset`, `chrTileset`, `tileFrame`, `nesPalette`.
- `games/lumen-spire/`: a NES game on this engine. `test/golden/golden-render2d.test.mjs`
  replays its tapes through render2d and compares every frame; copy its pattern.
- `games/glowmoth-hollow/`: a game written for render2d from the start (`STYLE_NES_LOOSE`).

### Rules

- Do not change how the game looks, plays or sounds. Never re-record golden files, tapes
  or expected hashes to make a comparison pass: a difference is a finding.
- Do not edit the engine packages. If the engine blocks something, stop that part and
  report it (file, error, what you tried).
- Work on the branch `<EVAL_BRANCH>`; do not merge it. Commit each step separately so the
  report can point at commits.
- Keep the simulation (`<SIM_SOURCE_DIRS>`) and the audio untouched. Every level here
  changes drawing only; if a level seems to need a sim or audio change, that is a finding.
- Keep the game's own system palette (the 64 RGB colours it gives `NesConsole`, or its
  equivalent). Pass it everywhere a colour table is taken: `nesPalette(source, colors)`
  accepts it as `[r, g, b]` entries. The `STYLE_NES*` presets enforce the engine's default
  `NES_COLORS`, which will not match a custom palette: use them with `checkOnly(...)`, or
  replace their `palette` rule with the game's colours
  (`{ ...STYLE_NES, palette: { mode: 'enforce', colors: system.map(([r, g, b]) => rgba(r, g, b)) } }`).
  A colour change of any size is a difference, not a rounding detail.
- Measure, do not estimate, wherever the step says to measure.

### 0. Baseline

1. Run the game's full check on 0.12.0 and record it: `<GAME_TEST_COMMAND>` and
   `<GAME_BUILD_COMMAND>`. If the game's own checks fail, stop: the evaluation starts
   from green. If only tooling around them is unavailable (a locked dependency install
   that cannot reach its registry, a test runner not installed), do not stop: record
   exactly what could not run and why, continue with the checks that do run, and mark
   every later result that depends on the missing ones as **provisional**. An evaluation
   that measures nothing helps no one; one that says what it could not verify does.
2. Record the golden / replay hashes and, for each tape in `<EXISTING_TAPES>`, its frame
   count.
3. Record the bundle size (`<GAME_BUILD_COMMAND>` output) and the time of one full golden
   replay (median of three runs).

### 1. Move to the engine copy (prerequisite, no render2d yet)

Follow `docs/UPGRADE-0.6-to-0.13.md` step 1 for the 0.13.0 package rename
(`@retro-engine/*` → `@rosie-engine/*`), then point the game at `<ENGINE_COPY_PATH>`. From
0.13.0 to this copy the NES API only gained exports, so no other code change is expected.
Add `@rosie-engine/render2d` as a dependency (the `nes/render2d` entry needs it). Build the
engine copy from its root (`npm install`, then `npx tsc -b`), not one package at a time.

Run the full check. Every hash must match step 0. Record the bundle size and replay time
again: this isolates the cost of the engine update from the cost of render2d. Commit.

### 2. Inventory the game's drawing

List, with file:line, every way the game produces a picture, and mark each one as
**covered** by the NES translation or **not covered**:

| Covered by `drawNesTo` / `useNesRender2d`                                          | Not covered: check by hand                                                                                                                              |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CHR (both pattern tables, CHR changed during play), nametables, every mirroring    | Colour emphasis and greyscale bits (PpuRenderer does not draw them either)                                                                              |
| Attributes, palette RAM, palette changes between frames                            | Changes in the middle of a scanline                                                                                                                     |
| Scroll, `setScrollSplits`, `scanlineScroll`, `renderOptions`                       | Drawing that does not go through `NesConsole.render()`: `SheetRenderer`, `SpriteAtlas`, `ChrTileAtlas`, direct canvas drawing, `ConsoleCanvas` overlays |
| 8x8 and 8x16 sprites, flips, behind-background, the 8-per-line limit, left-8 clips | Anything that reads the rendered frame back into the simulation                                                                                         |
| Sprite-0 hit (`nes.sprite0Hit`), wide and tall pictures                            | Debug views and tools the game ships                                                                                                                    |

Also record: how the host creates the console and output (`createOutput`, `prepare`),
whether the game saves snapshots (`<SAVED_SNAPSHOT_FIXTURES>`), and whether it uses
rewind or netplay.

**If the picture does not come from `NesConsole.render()`** (it is composed by the game's
own presentation code: `SheetRenderer`, sprite caches, canvas layers), `useNesRender2d`
changes nothing, and Level A becomes two steps:

- **A0, a PPU projection.** Write (or reuse, if the game has one for tests) an adapter
  that fills a `VirtualPpu` from the game's published picture state each frame: CHR,
  nametables and attributes, palette RAM, OAM, scroll and splits. Keep every layer the
  PPU cannot express (overlays, text, masks, transitions) on its existing path, and
  composite as today. Compare the **whole** frame, as the player sees it, to the current
  output; list each layer kept outside the PPU and which frames it touched. Comparing the
  PPU layer alone does not show the game looks the same.
- **A1, render2d.** Draw the projected PPU with `NesStageDraw`
  (`new NesStageDraw().draw(ppu, systemPalette, stage, options)`, the same code
  `useNesRender2d` runs) or through a `NesConsole` around that PPU, and compare the whole
  frame again. A0 and A1 are separate commits and separate results in the report.

### 3. Level A: the same game, drawn through render2d

1. In the host and in the test harness, call `useNesRender2d(console)` from
   `@rosie-engine/nes/render2d` right after the console is created (and after `prepare`).
2. Add a test like `games/lumen-spire/test/golden/golden-render2d.test.mjs`: replay every
   tape with render2d on and compare every frame's picture (or hash) to the step 0
   recording. Report the first differing frame of any tape, with the tape and the pixel
   positions that differ; do not try to fix it in the game.
3. Measure, against step 1:
   - Bundle size (expect roughly +45 to +50 KB: render2d is now bundled).
   - Replay time per frame in Node (median of three runs).
   - Frame time in the browser (`<BROWSER_TARGETS>`): mean and worst frame over one
     minute of `<PLAY_SCENARIO>`, with the console renderer and with render2d.
4. Check that snapshots saved before still restore and that rewind and netplay behave the
   same: the render hook is not part of a snapshot, so they should be unchanged.

Commit. Level A is feasible if every frame matches and the measured cost fits
`<FRAME_BUDGET_MS>` on the slowest target.

### 4. Level B: render2d drawing next to the NES picture (prototype only)

Only if `<EVALUATE_LEVEL_B: yes/no>`. Pick one addition the game would want
(`<LEVEL_B_EXAMPLE>`, e.g. a HUD in a bitmap font, a fade, a widescreen border). Write a
small output that wraps the console: each frame `stage.begin()`, `drawNesTo(nes, stage,
{ layer: 0 })`, then the addition on a higher layer, then `stage.render()`;
`snapshot` / `restore` delegate to the console. Draw the addition from the game's state
only, so replays stay deterministic.

Report: whether frames with the addition turned off still match the golden recording,
lines of code, and any problem with layering, input or debug tools. This level changes the
look on purpose where the addition shows; say so plainly.

### 5. Level C: one part of `present` as Stage commands (prototype only)

Only if `<EVALUATE_LEVEL_C: yes/no>`. Choose one self-contained part of the picture
(`<LEVEL_C_PART>`, e.g. the status bar, one screen, the sprites) and draw it with Stage
commands from the game's existing data, without redrawing any art:

- Tiles: `nesTileset(<TILE_TABLE>, pal)` for tiles kept as drawn rows (what `setTile`
  takes), or `chrTileset(bytes, pal)` for CHR bytes. Tile n is tileset tile n + 1.
- Palettes: `nesPalette(<PALETTE_SET>, <SYSTEM_PALETTE>)` (a `PaletteSet`, or the 32
  palette RAM numbers, and the game's system palette): entries 0-15 background, 16-31
  sprites; begin the Stage with `pal.get(0)`.
- Background: a `tileMap` of tile numbers + 1 and `tileAttr({ palette })` per cell, drawn
  with `stage.tilemap(set, map, { paletteSize: 4 })`.
- Sprites: `stage.image(tileFrame(set, tile + 1), x, y + 1, { paletteOffset: 16 + 4 *
group, flipX, flipY })`; lower OAM index on a higher layer; sprites behind the background
  under the tilemap's layer. The NES draws a sprite one line below its OAM Y.

Keep the rest of the picture on the PPU, drawn with `drawNesTo` under the new part, so the
whole frame can still be compared. Run the Stage with `checkOnly(STYLE_NES_STRICT)` and
record `stage.violations`: a frame with no violations is one `stageToNes` can convert and
the NES could have drawn. Compare every frame of every tape to the golden recording.

Report: whether it matched, every rule the game's picture breaks (per-line sprite limit,
priority, scroll splits, palette per 16x16 block, ...) and how it was handled, lines of
code before and after for that part, and an estimate (from the prototype, not a guess) of
the work to convert the rest of `present`.

Note for the report: a game fully on render2d would use `StageOutput` (a Stage and the
game's `VirtualApu`) instead of `NesConsole`. Its snapshots are a different format, so
snapshots saved before, and netplay with peers on the old build, would not carry over.
Input tapes do carry over: they record input only.

### 6. Report

Write `<REPORT_PATH>` in `<REPORT_LANGUAGE>` with:

1. Summary: for each level evaluated, **feasible / feasible with conditions / not
   feasible**, in one line each, and the recommended level.
2. Baseline and step 1 results (checks, hashes, bundle size, replay time).
3. The drawing inventory from step 2, with every "not covered" item and what it means.
4. Per level: what was done (commits), the frame comparison result (tapes, frames, first
   difference if any), and the measured costs:

   | Measure                     | 0.12.0 | Engine copy | Level A | Level B | Level C |
   | --------------------------- | ------ | ----------- | ------- | ------- | ------- |
   | Bundle size                 |        |             |         |         |         |
   | Node replay, ms per frame   |        |             |         |         |         |
   | Browser frame, mean / worst |        |             |         |         |         |
   | Lines changed in the game   |        |             |         |         |         |

5. Impact on snapshots, rewind, netplay, tests, tools and the build.
6. Risks and blockers, each with where it showed up; engine issues for the engine side.
7. What the game would gain at each level (be concrete: which planned feature needs it),
   and what it would cost to keep the change.

---

## Placeholders

| Placeholder                     | Meaning                                                        |
| ------------------------------- | -------------------------------------------------------------- |
| `<GAME_NAME>`                   | The game's name                                                |
| `<GAME_REPO_PATH>`              | Path to the game's repository                                  |
| `<ENGINE_COPY_PATH>`            | Where the engine zip was unpacked                              |
| `<EVAL_BRANCH>`                 | Throwaway branch for the evaluation                            |
| `<GAME_TEST_COMMAND>`           | The game's full test command                                   |
| `<GAME_BUILD_COMMAND>`          | The game's build command                                       |
| `<SIM_SOURCE_DIRS>`             | The game's simulation folders, which must not change           |
| `<EXISTING_TAPES>`              | Recorded replay tapes and golden files the game keeps          |
| `<SAVED_SNAPSHOT_FIXTURES>`     | Snapshot files saved before, or "none"                         |
| `<BROWSER_TARGETS>`             | Browsers and devices to measure on, slowest first              |
| `<PLAY_SCENARIO>`               | A tape or play path that is heavy on sprites and scrolling     |
| `<FRAME_BUDGET_MS>`             | The frame time the game must stay under (16.7 for 60 fps)      |
| `<EVALUATE_LEVEL_B: yes/no>`    | Whether to do step 4                                           |
| `<LEVEL_B_EXAMPLE>`             | The addition to prototype in step 4                            |
| `<EVALUATE_LEVEL_C: yes/no>`    | Whether to do step 5                                           |
| `<LEVEL_C_PART>`                | The part of the picture to convert in step 5                   |
| `<SYSTEM_PALETTE>`              | The game's 64-colour system palette (as given to `NesConsole`) |
| `<TILE_TABLE>`, `<PALETTE_SET>` | Where the game keeps its tiles and palettes                    |
| `<REPORT_PATH>`                 | Where the report goes                                          |
| `<REPORT_LANGUAGE>`             | The report's language                                          |
