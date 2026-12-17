# Plan: a general-purpose 2D renderer with optional NES / SNES style rules

Status (2026-12-11): the Phase 0 spike is done. The results were in
`spikes/render2d-phase0/RESULTS.md` (since removed, see commit `e532eda`): determinism passes
(the hash chains match in Node and Chromium), and speed is far better than expected (1280×720
with 4,000 sprites, 8.3 ms a frame in Node, 7.1 ms in Chromium). Firefox and Safari are not
checked yet.

Phases 1–5 are done. Phase 1: `@rosie-engine/render2d` (experimental), `Stage` up to 1280×720,
with image, tilemap, rect, line, text, clip and layer. Decisions: a resolution limit of
1280×720; `present` takes only integers; `Stage` needs no snapshot. Phase 2: asset packs
(`AssetPack`, `.r2d`), build-time style checks and the `rosie-pack` command. Phase 3: world
coordinates with `stage.view`, `Camera2d`, tilemap parallax and single-axis repeat. Phase 4:
style rules (`new Stage(256, 240, STYLE_NES)`) and the `stage.violations` report. Phase 5: the
example game `games/glowmoth-hollow`.

Related plans:

- `PLAN-limits.md`: optional hardware limits for the NES / SNES PPU. That plan covers the
  "faithful mode"; this one covers the "free mode plus style rules".
- `PLAN-poly-3d.md`: a 3D virtual console. Like this plan, it "adds a kind of output on top of
  core".

## Direction

ROSIE is **a web game engine with determinism, replay and netplay, which can opt into NES / SNES
limits for a retro style**:

- Games that want no limits use `render2d`: any resolution, RGBA images, rotation and scaling,
  semi-transparency.
- Games that want a retro look turn on style rules in `render2d` one by one, such as resolution,
  palette and sprites per line.
- Games that want the faithful feel keep using the `nes` / `snes` PPU.

There are two ways to get a retro look, and both stay:

| Approach             | Drawn with                                              | Pros                                     | Cons                                                             |
| -------------------- | ------------------------------------------------------- | ---------------------------------------- | ---------------------------------------------------------------- |
| A. Structural limits | The `nes` / `snes` PPU (tiles, palettes, OAM)           | Faithful; always fits the hardware       | Art has to be prepared to the rules                              |
| B. Style rules       | `render2d`, plus rules that can be turned on one by one | Easy to start with, few limits on assets | Structural traits such as attribute colouring cannot be imitated |

## Goals and non-goals

**Goals**

- A general-purpose, determinism-friendly 2D renderer; games still write `init` / `step` /
  `present`.
- Style rules can be chosen one by one, each with three levels: off, check only, enforce.
- The software renderer's output matches pixel for pixel, so golden image tests can run across
  browsers.
- The existing `nes`, `snes`, games, tapes and goldens are not affected at all.

**Non-goals**

- No competing with Phaser or PixiJS on features. No physics engine, scene editor or UI
  framework.
- No rebuilding the PPU inside `render2d`. For faithful tile and palette behaviour, use `nes` /
  `snes`.
- No change to core's public API (none looks needed for now).

## What the existing architecture already provides

| Existing                                                                        | Use                                                                                          |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| `GameModule` / `GameHarness` / `ReplaySession` / `RollbackSession` / `TapeFile` | Unchanged. Replay, rewind, saves and netplay work the same for `render2d` games              |
| `RasterOutput`                                                                  | `Stage` implements it, so `web`'s `ConsoleCanvas` draws it unchanged                         |
| `SnapshottableOutput`                                                           | Not needed: `Stage` redraws every frame (see "Design"), so there is no picture state to save |
| `DeterministicMath` (`fixedSin`, `fixedCos`, `ANGLE_UNITS`)                     | For rotation, so the software renderer's results match pixel for pixel                       |
| `ScrollCamera`                                                                  | Camera follow and scrolling                                                                  |
| `Animation`, `ObjectTable`, `SlotPool`                                          | Animation and object management, already independent of the hardware                         |
| `AudioSink` / `AudioSync` / `ChipAudioSink`                                     | Sound keeps the command model                                                                |
| `DETERMINISM_RULES` in `core/lint`                                              | Keeps protecting the simulation code                                                         |
| `web`'s `DebugOverlay`, `SaveSlots`, `broadcastLink`                            | Used as they are; style check results also show in the overlay                               |

Dependency rule: `render2d` imports only `core`.

## Design

### Architecture

```
game step()   ──(integer state)──▶ snapshot / hash (not affected by the picture)
game present() ─▶ Stage (rebuilds the draw list every frame)
                   ├─ assets: atlas, bitmap font, tileset (loaded in prepare, fixed after)
                   ├─ draw list: image, rect, line, tilemap, text, each in a layer
                   ├─ style rules: resolution, palette, coordinate snap, rotation, alpha, sprites per line…
                   ├─ software renderer → RGBA (RasterOutput.render), pixel for pixel
                   └─ later: a WebGL backend (faster, but not guaranteed pixel for pixel)
```

### Immediate mode: redraw every frame

Every frame `present` adds everything to draw to the draw list again; `Stage` keeps no state
from the last frame.

- Benefit: there is no picture state to snapshot, so the first frame after a rewind or a load is
  always right.
- The same as the NES OAM: sprites are rebuilt every frame anyway.
- Cost: the draw list is rebuilt every frame. That is no problem for 2D games with few objects;
  Phase 0 measures it.

### Drawing calls (first draft)

```ts
stage.image(atlas.frame('hero-run', 2), x, y, {
  flipX,
  flipY,
  angle, // ANGLE_UNITS (4096 = one turn), integer
  scale, // 8.8 fixed point, 256 = 1x
  alpha, // 0..16
  tint, // RGBA or undefined
  layer, // lower numbers draw first
});
stage.tilemap(tileset, map, { scrollX, scrollY, layer });
stage.text(font, 'SCORE 000100', x, y, { layer });
stage.rect(x, y, w, h, color, { layer });
stage.line(x0, y0, x1, y1, color, { layer });
stage.clip(x, y, w, h); // later calls draw only inside this area
```

All coordinates and parameters are integers. `present` itself does not affect the state, but
for the software renderer to match pixel for pixel, its input has to be integers.

### Assets

Decoding PNG in the browser may apply colour management and premultiplied alpha, and different
browsers are not guaranteed to give the same result. So:

- A build-time script converts PNG into ROSIE's own format (RGBA or indexed colour, plus atlas
  position data). Games read the converted files in `prepare`, and Node tests can read them
  directly.
- The same script is also a good place for style checks, such as "this image uses 5 colours;
  the NES style allows at most 3 plus transparent". This is the "asset conversion tool" that
  `PLAN-limits.md` mentions.

### Style rules

Each rule has three levels:

- `off`: ignored.
- `check`: draws as usual but records the violations, visible in the debug overlay and in tests.
- `enforce`: the renderer applies the rule itself, for example quantising colours to the palette
  or not drawing sprites past the per-line limit.

| Rule                 | NES style                  | SNES style                          | Behaviour with `enforce`                                                                                        |
| -------------------- | -------------------------- | ----------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `resolution`         | 256×240                    | 256×224 or 256×239                  | The Stage cannot be built with the wrong size; several sizes can be listed, or only the width or height limited |
| `palette`            | The NES's 64 colours       | BGR555                              | Assets and `tint` are quantised to the palette                                                                  |
| `colorsPerSprite`    | 3 colours plus transparent | 15 colours plus transparent         | Checked only at build time; images are not changed at run time                                                  |
| `rotation` / `scale` | Not allowed                | Allowed only on Mode 7 style layers | Angle and scale are ignored                                                                                     |
| `alpha`              | Not allowed                | Only 50% and additive               | Changed to the nearest allowed value                                                                            |
| `spritesPerLine`     | 8                          | 32                                  | Extra ones are not drawn; flickering in turn is an option                                                       |
| `tileSize`           | 8×8                        | 8×8 or 16×16                        | Tilemaps accept only this size                                                                                  |
| `pixelSnap`          | On                         | On                                  | Coordinates and scrolling snap to whole pixels                                                                  |

Common combinations are presets: `STYLE_FREE` (all off), `STYLE_NES`, `STYLE_SNES`,
`STYLE_NES_LOOSE` (the NES palette, 240 lines high, any width, no sprite count limits).
`resolution` can give `width` / `height` (leave one out and that side has no limit) and `sizes`
(several `[width, height]`); matching any one passes. render2d itself knows no console:
`STYLE_FREE` stays in render2d, the NES presets and `NES_COLORS` live in
`@rosie-engine/nes/render2d`, and the SNES ones in `@rosie-engine/snes/render2d` (built from
constants such as `PPU_WIDTH`, `SCROLL_PLANE_WIDTH` and `SNES_HEIGHT`).

**Hardware limits beyond the picture (done, tested in
`tests/synthetic/render2d-style-limits.test.mjs`):** developers can start from the free end and
add limits one at a time, up the ladder
`STYLE_FREE → STYLE_NES_LOOSE → STYLE_NES → STYLE_NES_STRICT` (the same for SNES).

| Rule               | NES (`STYLE_NES_STRICT`)                | SNES (`STYLE_SNES_STRICT`)             | With enforce                                                                  |
| ------------------ | --------------------------------------- | -------------------------------------- | ----------------------------------------------------------------------------- |
| `spritesPerFrame`  | 64                                      | 128                                    | Images past the limit are not drawn (earlier ones count first)                |
| `spriteSizes`      | 8×8, 8×16                               | 8×8, 16×16, 32×32, 64×64, 16×32, 32×64 | Images of other sizes are not drawn                                           |
| `tileCount`        | 256 kinds of tile per tileset per frame | 1024 kinds                             | Only `check`: which tiles to drop is the game's choice                        |
| `paletteBlock`     | One palette number shared per 16×16     | Not needed (one per tile)              | Uses the palette of the block's first non-empty cell                          |
| `backgroundLayers` | 1 map                                   | 4 maps                                 | Extra maps are not drawn; drawing the same map again counts as the same layer |
| `effects`          | Only `lineScroll` allowed               | All allowed                            | Effects that are not allowed are removed                                      |

The effects `effects` can list: `lineScroll`, `paletteLines`, `lineBackground`, `affine`,
`colorMath` (including the sub screen), `brightness`, `mosaic`, `window`.

Every frame the NES / SNES translation layer (Phase 13) draws meets its own new STRICT rules:
this is checked during the random-state comparisons (30 for NES, 40 for SNES), which means
"what the console can draw, STRICT allows". The other direction is done too:
`stageToNes(stage)` (`packages/nes/src/StageToNes.ts`, tested in
`tests/synthetic/stage-to-nes.test.mjs`) turns one render2d frame into `VirtualPpu` state (CHR,
four nametables, attributes, palette RAM, OAM, scrolling and splits), then draws it with the old
`PpuRenderer` and compares pixel for pixel. 60 random frames that meet STRICT (background with
lineScroll, flips, wrapped or unwrapped maps, up to 80 sprites, front and back layers, the left 8
mask) all convert and give the same pixels; the sprites dropped by the sprite limit are dropped
the same way too. The exception is the NES's colour line writes (palette, greyscale, emphasis;
see `PLAN-nes-fidelity.md` F3): they translate into `paletteLines`, which STRICT reports, so such
a frame is outside STRICT. Line writes to the layers, the left 8 mask and the pattern tables are
still within STRICT.

Assets from old NES games can be reused as they are: `nesTileset`, `chrTileset`, `tileFrame` and
`nesPalette` (`packages/nes/src/NesAssets.ts`, tested in `tests/synthetic/nes-assets.test.mjs`)
turn `setTile` tile rows, CHR bytes and `PaletteSet` into render2d tilesets and a 32-colour
`Palette`. Backgrounds and sprites drawn with them on a Stage match `PpuRenderer` drawing the
same data pixel for pixel.

When a frame cannot be converted, the conversion says why. The gaps these reasons found are now
rules, added to `STYLE_NES_STRICT`:

| Rule                                  | What it governs                                                                     | NES (STRICT)             | With enforce              |
| ------------------------------------- | ----------------------------------------------------------------------------------- | ------------------------ | ------------------------- |
| `draws`                               | Which kinds of drawing are allowed                                                  | Only `tilemap`, `sprite` | Others are not drawn      |
| `indexedArt`                          | Images and tilesets must be indexed, with index 0 transparent                       | On                       | Not drawn                 |
| `tint`                                | Tinting                                                                             | Not allowed              | Not tinted                |
| `spriteArea`                          | The range of a sprite's top-left corner                                             | x ≥ 0, y ≥ 1             | Not drawn                 |
| `spriteSizes.oneSize`                 | Only one sprite size per frame                                                      | On                       | Other sizes are not drawn |
| `tileCount.countEmpty`                | Empty cells count as a kind of tile too                                             | On                       | (check only)              |
| `frontLayer`, `tileFlip` in `effects` | Tile front and back layers, flips                                                   | Not allowed              | Removed                   |
| `onePalette`                          | One palette shared by the whole frame                                               | On                       | Check only                |
| `paletteRanges`                       | The colour numbers tilemaps / sprites may use                                       | 0–15 / 16–31             | Check only                |
| `scrollPlane`                         | The shown cells must fit in the scroll plane, and block palettes align to the plane | 512×480, 16              | Check only                |
| `clip`                                | Clip can only be the whole screen or the left 8 masked                              | 0 or 8                   | Check only                |

Colours get no rule of their own: the conversion first applies the frame's palette rule (the
nearest NES colour, as in the Stage's picture), so any colour works.

**The guarantee:** most of `STYLE_NES_STRICT`'s rules are enforce (fixed automatically); five
are check only (`tileCount`, `onePalette`, `paletteRanges`, `scrollPlane`, `clip`). As long as
these five report nothing, the frame always converts to `VirtualPpu`, and `PpuRenderer` draws
the same pixels. A test checks this with 200 random frames with all kinds of deliberate
violations (`stage-to-nes.test.mjs`): 171 meet the condition, all convert and match pixel for
pixel, and 50 of them have no violations at all. The translation layer draws its sprites as a
whole plane (`sprite: false`), so the sprite rules are guaranteed by `nesSpriteLine` /
`snesSpriteLine` themselves, not through the style rules.

Rule names follow the `limits` in `PLAN-limits.md` as far as possible, so the "faithful mode"
and the "style mode" use the same words.

### Using it with the NES / SNES PPU (later)

`Stage` can draw any `RasterOutput` (such as `NesConsole`) in as a layer. For example:

- The game picture is drawn by the NES PPU, and the pause menu and dialogue boxes are drawn on
  top with `render2d`.
- The 3D plan's `PolyConsole` can add a 2D HUD the same way.

## Phases

All times are rough estimates, revised after Phase 0.

### Phase 0: Spike (1 week): done, see `spikes/render2d-phase0/RESULTS.md`

- A software renderer prototype: draw N sprites at 640×360 and 1280×720, including rotation,
  scaling and semi-transparency.
- Measure the frame time in Node and Chromium, and compare the picture hash chains of 600 frames
  on both.
- Output: how large a resolution and how many sprites the software renderer can handle, written
  in `spikes/render2d-phase0/RESULTS.md`.
- If 1280×720 does not hold up, the Phase 1 limit is 640×360, and large pictures wait for the
  WebGL of Phase 6.
- Result: 1280×720 holds up (4,000 sprites in about 7–8 ms on an M1 Pro), so the suggested
  Phase 1 limit is 1280×720; phones are not measured yet.

### Phase 1: `Stage` and drawing calls (2–3 weeks): done: `packages/render2d`, tested in `tests/synthetic/render2d.test.mjs`

- `Stage`: implements `RasterOutput` and provides image, rect, line, text, clip and layer.
- A software renderer with integer arithmetic, pixel for pixel.
- Tests: golden images for each call, and the right picture after a rewind and a load.

### Phase 2: Asset pipeline (2 weeks): done: `AssetPack`, `buildAssetPack`, `rosie-pack`, `decodePng`, tested in `tests/synthetic/render2d-assets.test.mjs`

How it differs from the original plan:

- **Images are not packed into one atlas.** Each PNG is its own `Image2d`; an "atlas" is just
  named frames in the asset pack. The software renderer does not care how many images the
  sources are; packing only helps the GPU, and waits until the WebGL of Phase 6 really needs it.
- **The PNG decoder is our own plain TypeScript** (inflate included) and does not depend on Node
  or the browser. So the build tools run anywhere, and there is surely no colour management.
- **An asset pack is one binary file** (`.r2d`): a JSON header plus pixel data; images with no
  more than 256 colours are stored as indexed colour.

- A build script: PNG → atlas, bitmap font, tileset.
- A run-time loading API, used in `prepare`.
- Build-time style checks (`colorsPerSprite`, `tileSize`), with error messages that name the
  image and the position.

### Phase 3: Tilemap and camera (1–2 weeks): done, tested in `tests/synthetic/render2d-camera.test.mjs`

How it differs from the original plan:

- **2026-12-15: `Camera2d` has moved to `@rosie-engine/core/world2d`**; render2d keeps its old
  export. Collision (`moveBox`, `boxesOverlap`) is there too. A physics engine is still a
  non-goal.
- **Core's `ScrollCamera` is not used.** It was written for NES games (one screen per section,
  scrolling only at a pivot, 16-bit wraparound), while general 2D games want a dead zone, smooth
  follow and world bounds. So `Camera2d` is written separately: plain data, integers, kept in the
  game state, so it can be snapshotted and replayed like the rest of the state.
- **Parallax needs no hand-computed scroll for each layer**: after `stage.view(x, y)` the calls
  use world coordinates, and a tilemap's `parallax` (8.8) sets how much this layer moves with the
  camera.
- **A tilemap can repeat along one axis only** (`wrap: 'x'`): parallax backgrounds usually
  repeat left and right, not up and down.
- A 4096×2048 tile map draws only the visible part each frame; `tileAt` / `setTile` let `step`
  do collision and change the map.

- `stage.tilemap`: large maps draw only the visible part.
- With `ScrollCamera`, parallax scrolling uses a scroll amount for each of several layers.

### Phase 4: Style rules (2 weeks): done, tested in `tests/synthetic/render2d-style.test.mjs`

How it differs from the original plan:

- **Two levels, not three**: a rule left out is `off`; a rule given is `'check'` or
  `'enforce'`. `checkOnly(STYLE_NES)` turns a whole preset into report only, to see what a style
  would change.
- **`colorsPerSprite` is checked only at build time** (`AssetSpec.style` from Phase 2). At run
  time the images have already been converted, scaled and tinted, so counting colours means
  little. Semi-transparent pixels inside images are checked at build time too; the run-time
  `alpha` rule only governs the `alpha` option.
- **No `pixelSnap`**: coordinates take only integers anyway.
- **`palette` applies to the whole finished picture**, so blending and `tint` results are
  quantised too. The nearest colour uses the squared RGB distance, and ties go to the earlier
  colour in the palette. SNES is `'bgr555'`: 5 bits per channel, expanded back to 8 bits the
  SNES way.
- **`spritesPerLine` counts from the frontmost image** (the last drawn counts first, as NES OAM
  0 is in front). Only the extra lines are not drawn, not the whole image. With `flicker: true`
  it rotates by the frame from `begin(background, frame)`, so every image gets a turn. Text and
  images with `sprite: false` do not count.
- **Report**: `stage.violations` has one entry per rule (`rule`, `count`, `message`, the first
  position), so tests can assert `[]` directly; `styleReport()` turns it into lines of text for
  the `extra` of `DebugOverlay` (render2d does not depend on web). This format will later also serve
  the hardware check mode in `PLAN-limits.md`; once both are done, we decide whether to move
  it into core.
- **Mode 7 style layers** (SNES allows rotation only on certain layers) are not done yet;
  `STYLE_SNES` does not limit rotation and scaling for now.

- The rules and presets in the table above, with the three levels `off` / `check` / `enforce`.
- A report format for the check results, shown in `DebugOverlay`; tests can also assert "no
  violations in strict mode".
- This report uses the same format as the "hardware check mode" in `PLAN-limits.md`.

### Phase 5: Example game (2–3 weeks): done: `games/glowmoth-hollow`

A small original platform game using `STYLE_NES_LOOSE`. A bot plays from the title to the exit
(about 1,260 frames, dying once) with no style violations in any frame; the golden test records
the picture hash and events of every frame of two tapes. It uses `Camera2d`, two parallax
layers, `tileAt` collision, `BitmapFont`, `visible` and `checkOnly(STYLE_NES)` (the debug panel
shows what the strict NES rules would object to: only the scaled-up title text).

API problems found along the way, left for later:

- **render2d has no sound.** `AudioSync` takes a console's `audio` state, and `Stage` has none,
  so the example game has no sound. Either render2d gets a sound command state like the
  consoles', or the sound commands come out of the console as an output of their own. (Phase 13
  added `StageOutput`.)
- **`text` cannot scale.** The title has to be drawn letter by letter with `image` and `scale`,
  working out the offset for "scaling from the centre" by hand. `text` could get `scale`, or
  `image` an option to scale from the top-left corner.
- **`tint` gives the exact colour only when the source is pure white (255).** NES white
  (#FCFCFC) tinted gold is off by a little, and the `palette` rule reports it. The example game
  switched to a pure white font; the docs should say so clearly, or `tint` should be exact for
  values other than 255.
- **Semi-transparent masks leave the palette**, so under `STYLE_NES_LOOSE` they are quantised
  and reported. The example switched to an opaque backing. This is what the rule is for, but the
  preset's description could point it out.
- **The example does not use `AssetPack`**: the art is written as text in content (content
  cannot import) and turned into `Image2d` in present. That is enough for a small game; asset
  packs wait for a game with real PNG art to prove them.
- **Key "presses"**: only `InputMapper` fills `FrameInput.edges`; bots and tests give only
  `held`, so the game keeps the last frame's keys to detect presses. This is core's design, not a
  render2d problem, but new games easily trip on it.

- A small original game using `STYLE_NES_LOOSE`, with golden tests and a test where a bot plays
  to the end.
- The aim is to prove the API is easy to use, not to make a big game.

### Phase 6: WebGL backend (3–4 weeks, can wait): done: `StageGl`, tested in `tests/synthetic/render2d-gl.test.mjs`, comparison page in `demos/render2d-webgl`

How it was done and the results:

- **In render2d, not web.** `StageGl` uses only the browser's built-in WebGL2 and needs no web
  package; that way web does not depend on render2d. When there is no GPU, `create` returns null
  and the game keeps using `ConsoleCanvas`.
- **Two layers.** `stage.frame()` gives the sorted draw list with the style rules applied
  (except palette); `planFrame` is a pure function that turns it into GPU operations (images with
  the same image and the same clip become one instanced draw, rows dropped by `spritesPerLine`
  are cut into several scissor pieces, lines expand into the same Bresenham pixels as the
  software). This layer is tested in Node; `StageGl` itself is tested with a fake WebGL2 context
  that records the calls.
- **Tilemaps look up in the shader**: the map is stored as an R16UI texture, one full-screen
  draw per tilemap.
- **Palette is applied at display time**: the shader finds the nearest colour for each colour,
  with the same rule as the software (squared distance, ties go to the earlier one). The first
  idea was a 64-level lookup texture, but the quantising made a few pixels pick the wrong
  colour, so it compares directly instead.
- **tint and alpha follow the software's integer steps in the shader**. Compared with the
  software (M1 Pro, Chrome): translation, flips, tilemap, rect, line, clip and palette are almost
  exactly the same; the only differences are in the last bit of semi-transparent blending (off
  by at most 1). Rotated and scaled edges sample a few pixels differently.
- **Speed**: 1280×720, 4,000 rotated, scaled, semi-transparent sprites plus one tilemap layer:
  about 40 ms in software, about 3 ms in WebGL (including building the draw list).
- **Not done**: images are not packed into an atlas (calls with the same image are batched
  anyway); the style violation report comes only from the software renderer.

- A WebGL version of the same draw list, for large resolutions and many objects.
- WebGL is not guaranteed pixel for pixel, so golden image tests run only on the software
  renderer. State hashes and replay are not affected.

### Phase 7: Using it with NES / SNES / poly (1 week, can wait): done: `stage.output`, tested in `tests/synthetic/render2d-output.test.mjs`

- `stage.output(nesConsole, x, y, { layer })`: draws another `RasterOutput` in as a layer.

How it was done:

- **Drawn as an image.** `output` reads the source's `render()` when called, copies it into an
  `Image2d` the Stage keeps for each source, and then treats it as an ordinary image call. So
  the image options (layer, scale, alpha, flips, rotation) and the style rules all apply, and
  neither the software nor the WebGL backend needs a separate way to draw it. Unscaled and
  opaque, it matches the source pixel for pixel.
- **Not a sprite by default**: a whole picture should not count towards `spritesPerLine`; give
  `sprite: true` to count it.
- **The picture is read at call time**: the source has to present first. Drawing the same source
  twice in one frame gives the same picture both times.
- **WebGL**: these images change every frame, so `planFrame` marks them `live`, and `StageGl`
  uploads them again each frame (the same image only once per frame).
- **Not done**: poly (3D) has no `RasterOutput` to try yet; core's audio is still managed by each
  console, and the Stage does no mixing.

## Part two: render2d replaces the NES / SNES drawing, losing no effect

After Phases 0–7, render2d can "look like the NES / SNES", but it cannot yet do several hardware
tricks: palette swaps, per-line scrolling (the NES's scroll splits, the SNES's HDMA), Mode 7,
colour math, brightness, mosaic, windows, and sound. For exactly the same effects today, the
only way is to bring `NesConsole` / `SnesConsole` in as a layer with `stage.output()`.

### Goals

- render2d gains **general** abilities that any 2D game can use, not NES / SNES-only features.
- The `nes` and `snes` packages keep the "hardware state": VRAM, CHR, nametables, CGRAM, OAM,
  registers, HDMA and scroll splits, snapshots. Their renderers become "translate the hardware
  state into Stage calls", drawn by render2d.
- `Style` rules bring the hardware limits back, and as now each rule can be `check` or
  `enforce`.

### Acceptance: no effect may be lost

- The tapes and goldens of `games/lumen-spire` and `games/saltwind-saga` stay the same pixel for
  pixel.
- New comparison tests: for the same PPU state, the existing `PpuRenderer` / `SnesRenderer` and
  the "translate into Stage, then draw" path must give the same RGBA. They cover the NES's scroll
  splits, 8×16 sprites, priority and the per-line sprite limit; and the SNES's modes 0/1/3/7,
  every HDMA target, colour math, brightness, mosaic and windows.
- Only the software renderer is compared. WebGL follows the Phase 6 principle and only has to
  come close.
- The old renderers stay as the reference until after Phase 13, when we decide whether to remove
  them.

### Principles

- **Effects are data, not callbacks.** Per-line parameters are arrays kept in the calls, so they
  can be snapshotted and hashed, and WebGL can upload them as textures.
- **Integer arithmetic.** As in Phase 1, the same calls draw the same pixels in every engine.
- **No cost for those who do not use it.** Calls that use no new ability draw the same way and
  at the same speed as now.

### Phase 8: Indexed images and palettes (2–3 weeks): done, tested in `tests/synthetic/render2d-palette.test.mjs`

- `IndexedImage`: each pixel stores a palette index (8 bits); index 0 can be set transparent.
- `Palette`: a set of colours that can change every frame in `present`; images and tilemaps look
  up the palette only when drawn.
- Image calls gain `palette` and `paletteOffset` (for example the NES's 4 sub-palettes, the
  SNES's 8 sets of 16 colours).
- Each tilemap cell gains fields: palette number, horizontal and vertical flip, priority.
  Priority lets one tilemap draw as two layers, "behind the sprites" and "in front of the
  sprites".
- `AssetPack` can store `IndexedImage` (images with 256 colours or fewer are already stored as
  indices, but are expanded to RGBA when read).
- WebGL: indexed images are stored as R8 textures and palettes as a one-row texture, looked up in
  the shader.
- Style: `colorsPerTile`, `subPalettes` (for example the NES background's 4 sets, each of 3
  colours plus the shared background colour), checked at run time.
- Acceptance: examples of palette cycling, recolouring one image and a hurt flash; the NES
  palette RAM's "0x10 / 0x00 shared" rule can be expressed with Style.

How it was done:

- **Calls keep the colours from when they were added**: `Palette` is copy-on-write, and a call
  takes a snapshot of the colours at that moment. If the palette changes within a frame, the
  calls before and after each use their own colours (per-line colour changes later rely on this
  too).
- **Per-cell attributes are in `map.attrs`** (another `Uint8Array`), not squeezed into the tile
  number: the low 4 bits are the palette number, then horizontal flip, vertical flip, front.
- **`frontLayer` decides front**: given a `frontLayer`, the same map becomes two calls, one
  drawing the normal cells and one the front cells.
- **Enforce works like the hardware**: indices past `colorsPerTile` wrap by remainder (as if the
  extra bits did not exist), and the palette offset rounds down to a whole set and wraps when past
  the number of sets. RGBA images still have their colour count checked only at build time.
- **The NES's shared background colour**: index 0 is transparent and shows the Stage's
  background colour, which is the NES's 0x3F00 / 0x3F10 sharing; no extra rule is needed.
- WebGL and software are 99.9% the same on the comparison page; the rest differ by 1 only.

### Phase 9: Per-line parameters (2–3 weeks): done, tested in `tests/synthetic/render2d-lines.test.mjs`

- Tilemap calls can give a scroll value for each line (`lineScrollX`, `lineScrollY`, arrays as
  long as the picture is high).
- The whole picture or a set of layers can give a background colour, palette colour overrides
  and brightness for each line.
- Maps to: the NES's `setScrollSplits`; the SNES HDMA's scrolling, fixed colour, brightness and
  CGRAM writes.
- WebGL: each line's parameters are stored as a 1 × height texture.
- Acceptance: examples of a status bar split, a wavy water surface, a sky gradient and parallax
  bands, and comparisons with the NES / SNES translation.

How it was done:

- `lineScrollX` / `lineScrollY`: one value per line, added to the tilemap's scroll; copied when
  the call is added. Any "which world line does this line show" can be expressed with it, so the
  NES's scroll splits and the SNES's HDMA scrolling are both special cases of it.
- `paletteLines`: changes a palette colour from a given line down; changes on the same line
  apply in the order added. They affect only the calls they are given to (the SNES's CGRAM HDMA
  affects everything, so the translation layer gives the same set to every call).
- `lineBackground`: one background colour per line (sky gradients, the SNES's fixed colour
  gradients).
- Brightness is done together with Phase 11 (it has to support per-line anyway).
- How the tests accept it: the same picture drawn line by line with "one clip per line, each with
  its own scroll and colours" must match pixel for pixel.
- WebGL: per-line scrolling uses a 1×height texture, and the background one rect per line;
  frames with `paletteLines` are drawn in software instead and handed to the GPU for display
  (`StageFrame.software`), so they always match, at software speed. Comparison page: per-line
  scrolling and backgrounds on the GPU differ by 1 only.

### Phase 10: Affine tilemap (Mode 7) (2 weeks): done, tested in `tests/synthetic/render2d-affine.test.mjs`

- Tilemap calls gain a 2×2 matrix, a centre point and a translation; with per-line matrices
  (from Phase 9) this gives perspective floors.
- Outside the map: repeat, transparent, or fill with one tile, matching the SNES's three
  settings.
- The arithmetic follows the SNES's fixed-point rules, so the translation matches pixel for
  pixel.
- Acceptance: racing and map rotation examples; SNES mode 7 translation comparisons.

How it was done:

- `affine: {a, b, c, d, centerX, centerY, outside, flipX, flipY, flipHeight}`, with the matrix
  in 8.8 fixed point; `affineLines` gives one matrix per line. Scrolling still uses `scrollX` /
  `scrollY` (`lineScrollX` / `Y` can be added too).
- The integer steps are exactly the SNES's Mode 7 (products are first truncated to multiples of
  64), and the tests compare directly with `SnesRenderer`'s Mode 7 output: rotation, scaling,
  the three outside modes, horizontal / vertical flips, HDMA per-line matrices, pixel for pixel.
- Style rules: rotating reports `rotation` and scaling reports `scale` (with enforce it draws as
  if unrotated and unscaled); colour rules check every cell of the whole map (up to 65536
  cells).
- WebGL: the same integer arithmetic is written in the tilemap shader, with per-line matrices in
  a 1×height texture; when values could get too large for 32 bits it draws in software instead.
  On the comparison page both scenes differ by 1 only.
- Also fixed: the tilemap shader's samplers all defaulted to unit 0 (samplers of different kinds
  cannot share a unit, and some drivers make the whole draw fail).

### Phase 11: Blending, compositing, brightness, mosaic (2–3 weeks): done, tested in `tests/synthetic/render2d-composite.test.mjs`

- Blend modes: `normal` (today's alpha), `add`, `subtract`, each with an optional "halve".
- **Composite groups**: several layers are drawn into one picture first, then blended with
  another group. This matches the SNES's main screen / sub screen, and lets ordinary games do
  "a whole group semi-transparent".
- Overall brightness (levels 0–15, matching the SNES's master brightness) and fixed colour
  blending.
- Mosaic: each layer can set a block size.
- Acceptance: every SNES colour math combination, fades in and out, a semi-transparent water
  surface; translation comparisons.

How it was done:

- Each call can add `screen` (`main` / `sub` / `both`), `math` (takes part in blending) and
  `mosaic` (1–16).
- `stage.composite({ math, brightness, bits })` sets the whole frame: `math` is add / subtract,
  optionally halved, against the sub screen or a fixed colour (`fixedLines` can vary per line),
  and `background: true` makes the background take part too; `brightness` is 0–15 and can vary
  per line; `bits: 5` computes at the SNES's precision (taking the top 5 bits of each channel,
  then expanding the result the SNES way), so the Phase 13 translation can match pixel for
  pixel.
- The SNES details are followed: where the sub screen has nothing, the fixed colour is used, and
  it is not halved there; brightness 0 is fully black; blending comes before brightness.
- "A whole group semi-transparent" needs no separate composite group: draw those layers into
  another Stage and draw it on with `stage.output` and alpha (Phase 7 already has this).
- Implementation: as each call draws, a per-pixel flag table records "does the frontmost pixel
  blend"; the sub screen is drawn into a separate picture with a coverage table; mosaic draws
  into a scratch buffer first and then samples by block. Without these features the software
  speed is unchanged (comparison page, 4,000 sprites: 42.6 ms, 40.8 ms before, within the noise).
- WebGL: frames that use these are drawn in software and handed to the GPU for display (like
  `paletteLines` in Phase 9). Brightness and mosaic can move to the GPU later; that is a speed
  optimisation and does not change the results.

### Phase 12: Masks (1–2 weeks): done, tested in `tests/synthetic/render2d-windows.test.mjs`

- At most two horizontal spans per line, combined with OR / AND / XOR / XNOR, decide which layers
  show and where blending happens. The spans can change per line (Phase 9).
- Matches the SNES's windows 1 / 2 and `window.main`, `window.sub`, `window.color`. Ordinary
  games can use it for spotlights, circular transitions and split screens.
- Acceptance: SNES window translation comparisons; a spotlight example.

How it was done:

- `stage.windowSpans(w1, w2)`: two column spans (left..right, both ends included; left > right
  is empty), fixed or one per line (the SNES's HDMA windows).
- A call's `window: { w1, w2, logic }`: `inside` is within the span, `outside` is outside it;
  when both windows are used they combine with or / and / xor / xnor; covered areas are not
  drawn. The SNES's "a layer is masked by the window only on the main screen" is expressed by the
  translation layer splitting the call into a main call and a sub call.
- `composite({ colorWindow: { w1, w2, logic, clip, prevent } })`: `clip` turns main pixels black
  before blending, `prevent` stops blending there, each with four modes never / inside / outside
  / always, the same as the SNES.
- The implementation reuses mosaic's scratch-buffer drawing; frames that use windows are drawn in
  software instead of on the GPU.
- Tests: 33 window combinations compared pixel for pixel with a reference formula, plus per-line
  spans, use together with mosaic / blending / the sub screen, and every colour window mode.

### Phase 13: Move the NES / SNES drawing onto render2d, plus sound (3–4 weeks): done, tested in `tests/synthetic/render2d-nes.test.mjs`, `render2d-snes.test.mjs`, `render2d-sound.test.mjs`

- `NesConsole.drawTo(stage)` / `SnesConsole.drawTo(stage)`: translate the PPU state into Stage
  calls. The matching `IndexedImage` is updated only when CHR or VRAM changes (using the
  existing revision counters).
- The two existing games gain an option to draw through the new path, and run all their tapes
  and goldens.
- Sound: `VirtualApu` and `VirtualSnesAudio` become sound modules not tied to a console, so
  render2d games can use them too. Playing several sound effects at once has to be done together
  with N11 / S11 in `PLAN-limits.md`.
- Acceptance: everything under "Acceptance" above. Once it passes, we decide whether
  `PpuRenderer` / `SnesRenderer` stay as the reference or are removed.

How it was done and the results:

- `NesConsole.drawTo(stage)` / `SnesConsole.drawTo(stage)` (`NesStage.ts` / `SnesStage.ts`)
  translate the PPU state into Stage calls. `nes` and `snes` therefore depend on `render2d`
  (render2d does not depend on them, so the layers are core → render2d → console; the allow list
  in the `clean-source` test is updated to match).
- NES: the background is one tilemap of the whole scroll plane, scroll splits become
  `lineScrollX` / `Y`, and the left 8 pixel mask becomes a clip. The translation layer picks the
  sprites line by line (the per-line limit, lower OAM numbers first, sprites behind the
  background also hide the sprites behind them) and draws them as two indexed images (in front of
  / behind the background). Sprite-0 hit is worked out while picking the sprites: the same tiles
  and scroll the tilemap draws decide whether the background is opaque, with the same rules as
  `PpuRenderer` (`stageDraw.sprite0Hit`; `NesConsole.sprite0Hit` reports the path that drew
  last).
- SNES: one tilemap per BG (16×16 tiles split into four cells, the priority bit through
  `frontLayer`), Mode 7 through the affine tilemap; sprites are split into up to 8 images by
  priority and by "only palettes 4–7 take part in blending"; main / sub screen, colour math
  (5 bits), fixed colour, brightness, force blank, mosaic, windows and the colour window all use
  the options from Phases 11–12; every HDMA target becomes per-line data, and per-line changes to
  main / sub cut the calls into several row bands (clip).
- The sprite picking rules come out of `PpuRenderer` / `SnesRenderer` into shared functions
  (`nesSpriteLine` / `snesSpriteLine`); both paths use the same code, so they cannot drift apart.
- Comparison tests: 30 random NES states (five mirrorings, scroll splits, 8×16, the limit, the
  left mask, wide pictures) and 50 random SNES states (modes 0/1/3/7, large tiles, all map sizes,
  every HDMA target, colour math, brightness, mosaic, windows, wide and tall pictures), all the
  same pixel for pixel, with the same number of dropped sprites.
- Games: `useNesRender2d` / `useSnesRender2d` route `render()` through a Stage. The translation
  layer lives in its own entry points, `@rosie-engine/nes/render2d` and
  `@rosie-engine/snes/render2d`; the main entry does not import render2d, so games that use only
  the old renderers do not bundle render2d (when it sat directly in the consoles, lumen-spire
  grew from 92 KB to 141 KB and saltwind-saga from 163 KB to 214 KB; split out, they are back to
  92 / 163 KB, and the `clean-source` test checks this). The host no longer offers `?render2d`,
  since that would bundle render2d back in. `golden-render2d.test.mjs` runs every tape against
  the same goldens: lumen-spire 16,000 frames, saltwind-saga 6,000 frames, all the same. Speed:
  about 0.45–0.5 ms more per frame (Node, simulation included).

Later the NES translation changed to "recompute only on change" (following the Canvas drawing of
one NES-style game): each nametable page of the background is decoded into a cached image,
recomputed only when the page's contents, the CHR or the background pattern table change, and
each scroll band issues only a few image calls; when no line is over the sprite limit and no
"sprite behind the background hides a sprite in front", sprites are one 8×8 image call each.
Per-line scroll effects (more than 16 bands) and the sprite special cases above still take the
old tilemap and line-by-line picking, and the picture still matches pixel for pixel. On
lumen-spire's real pictures, `useNesRender2d` drops from 840 µs to 230 µs a frame, faster than
`PpuRenderer`'s 290 µs (Node, `render()` only). StageGl no longer uploads any texture when the
picture has not changed, and shaders are shared within one WebGL context.

- Known difference (noted in `SnesStage.ts`): if HDMA changes a layer's scroll, the Mode 7
  matrix or main / sub within a mosaic block, the result may differ. The random tests avoid this
  combination.
- Sound: `VirtualApu` / `VirtualSnesAudio` already depend only on core and need no console. New
  `StageOutput(stage, audio)`: render2d games present to it, the sound state goes into the
  snapshot (rewind and replay are right), and the host plays it as before with
  `AudioSync.apply(output.audio)`. Playing several sound effects at once still waits for N11 /
  S11 in `PLAN-limits.md`. `glowmoth-hollow` has no sound yet (it needs sound effect assets).

### Risks of part two

| Risk                                                                | Impact                                         | Response                                                                                                                                       |
| ------------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Software speed of per-line effects is not enough on large pictures  | 1280×720 with per-line effects may drop frames | Measure once each Phase; large pictures go through WebGL, the software renderer handles the goldens                                            |
| The API gets complex (per-line parameters, composite groups, masks) | render2d is no longer "simple"                 | All new abilities are optional; try them in one SNES example scene before fixing the API                                                       |
| The translation differs slightly from the old renderers             | Golden failures, or the API bent to match      | Comparison tests start in Phase 8, and differences are handled as soon as they appear; if needed the translation layer does a little more work |
| WebGL blending and per-line effects are hard to match exactly       | The GPU picture differs from the software      | As in Phase 6: goldens run only in software; the comparison page lists the differences                                                         |
| The hardware state and render2d each keep a copy of the data        | Memory and sync costs                          | Revision counters update only the parts that changed                                                                                           |

## Schedule overview

| Phase | Content                           | Estimate  | Can wait |
| ----- | --------------------------------- | --------- | -------- |
| 0     | Spike                             | 1 week    |          |
| 1     | `Stage` and drawing calls         | 2–3 weeks |          |
| 2     | Asset pipeline                    | 2 weeks   |          |
| 3     | Tilemap and camera                | 1–2 weeks |          |
| 4     | Style rules                       | 2 weeks   |          |
| 5     | Example game                      | 2–3 weeks |          |
| 6     | WebGL backend                     | 3–4 weeks | Yes      |
| 7     | Using it with other outputs       | 1 week    | Yes      |
| 8     | Indexed images and palettes       | 2–3 weeks |          |
| 9     | Per-line parameters               | 2–3 weeks |          |
| 10    | Affine tilemap                    | 2 weeks   | Yes      |
| 11    | Blending, compositing, brightness | 2–3 weeks |          |
| 12    | Masks                             | 1–2 weeks | Yes      |
| 13    | Move to render2d, sound           | 3–4 weeks |          |

Without Phases 6 and 7, about 10–13 weeks (Phases 0–7 are done). Part two (Phases 8–13) is about
12–17 weeks; Phases 8, 9 and 11 are needed to replace the NES / SNES drawing, and 10 and 12 only
for the SNES. Phases 8–13 are done too.

## Changes involved

### Registering the new package

The same as the other packages:

- The workspaces in the root `package.json`, and the references in `tsconfig`.
- `scripts/api-report.mjs`: add a report for `render2d`, with every module in `EXPERIMENTAL` at
  first.
- The `clean-source` test: every source file must be exported from `index.ts`.
- Tests go in `tests/synthetic/render2d-*.test.mjs` and import only by package name.
- The coverage thresholds stay as they are (lines 95%, branches 90%, functions 90%).
- The README's package table and the CHANGELOG.

### What will not change

- `packages/core`: the public API stays the same. If Phase 1 finds it needs a change, it must be
  a new optional field.
- `packages/nes`, `packages/snes`: untouched in Phases 0–12. Only Phase 13 adds `drawTo(stage)`;
  the existing renderers and API stay.
- `games/lumen-spire`, `games/saltwind-saga`: source, tapes and goldens unchanged.
- `packages/web`: `ConsoleCanvas` already draws any `RasterOutput`. Only Phase 4 adds the style
  check display to `DebugOverlay`.

## Main risks

| Risk                                                                     | Impact                                                  | Response                                                                                               |
| ------------------------------------------------------------------------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| The scope keeps growing into a do-everything general engine              | Never finished, and still no match for existing engines | Keep strictly to the non-goals; ask of each new feature "can the example game not be made without it?" |
| The software renderer is too slow                                        | Large resolutions have to wait for WebGL                | Measured in Phase 0: 1280×720 on desktop is fine; phones are to be measured in Phase 1                 |
| PNG decoding differs between browsers                                    | Golden image tests fail across browsers                 | Convert at build time; never decode PNG at run time                                                    |
| Floating-point numbers in `present` leak into the state                  | Replays diverge                                         | The `present` API takes only integers; the lint rules still apply to the simulation code               |
| Style rules and the PPU's faithful limits differ in naming and behaviour | Users are confused                                      | Both plans share one set of names, and the check reports share a format                                |

## Open questions

1. **Names**: `render2d` and `Stage` are both working names.
2. **Priority**: which comes first, this plan, `PLAN-limits.md` or `PLAN-poly-3d.md`? The
   hardware check mode in `PLAN-limits.md` and Phase 4 here can be done together.
3. **Resolution limit**: decided at 1280×720 (`STAGE_MAX_WIDTH` / `STAGE_MAX_HEIGHT`). Phones
   are not measured yet.
4. **Should `present` accept floating-point coordinates**: Phase 1 takes only integers for now
   (non-integers throw a RangeError). Integers only guarantees pixel-for-pixel results, but is
   less convenient to write. The other option is to accept floats and round them before they
   reach the renderer.
5. **Should part two go all the way**: after Phase 13 passes, should `PpuRenderer` /
   `SnesRenderer` stay as the reference, or be removed so render2d is the only way to draw? As it
   stands: both paths match pixel for pixel; the old renderers are about 0.5 ms a frame faster,
   and provide sprite-0 hit and the `colors` (BGR555) output. **Decided: keep the old renderers**
   as the default and the reference; `renderPath: 'render2d'` lets a game opt in. Sprite-0 hit
   has been translated to render2d; the `colors` (BGR555) output is still only in the old
   renderers.
6. **Sound**: `render2d` games will want to play several sound effects at once, which first
   needs N11 / S11 in `PLAN-limits.md` (a generalised sound command model). Phase 13 did
   `StageOutput` (one sound effect, like the consoles); several sound effects still wait for N11
   / S11.
