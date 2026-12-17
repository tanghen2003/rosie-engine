# Plan: bring `packages/snes` closer to the SNES

Status (2026-12-13): P0–P5 and A1–A4 are all done (branches `snes/p0-split`,
`snes/p1-direct-extbg-mode`, `snes/a1-dsp-voices`, `snes/a2-dsp-echo`, `snes/a3-dsp-sequencer`,
`snes/a4-dsp-tools`, `snes/p2-sprite-limits`, `snes/p3-offset-per-tile`, `snes/p4-hires`,
`snes/p5-interlace`). P2's hardware drop order: slivers are loaded from the end of the list
towards the front, and left to right within one sprite; a sprite at X = −256 counts towards range
(it takes one of the 32 slots but is not drawn), and sprite evaluation runs on every line except
during forced blank (also on lines where OBJ is off or brightness is 0), as on the hardware. P3's
render2d does only the first step (per-line planes); a native `columnScroll` would be a new
render2d feature and is not done. P4: in hi-res (and on a normal-width PPU, any line that uses
mode 5 or 6, whether set directly or through HDMA), render2d takes the "whole frame as one
full-colour image" path (simpler than per-line planes, and the pixels are always the same); the
even (sub) half pixels do colour math as in bsnes's `Screen::below()` (the sub colour blended
with the main colour or the fixed colour; a transparent sub uses CGRAM 0). Known difference:
bsnes uses some settings left over from the previous pixel here, this uses the current pixel's;
horizontal scroll counts in 256-wide units (doubled in hi-res). core's `PcmSource`,
`RasterOutput.pixelAspect` and web's `PcmStreamSink` are on the shared
`core/pcm-source-pixel-aspect`; `STYLE_SNES_HIRES` and `SnesDspSource implements PcmSource` are on
the branch `snes/hires-style-pcm`. P5: interlace in render2d also takes the whole-frame path; for
the BG in mode 5/6, line 2y + field, vertical scroll is not doubled. A3's browser playback side
is web's `PcmStreamSink`.

Related plans:

- `PLAN-limits.md`: optional hardware limits and the "hardware check mode". That plan lists BG
  modes 2/4/5/6, offset-per-tile, hi-res and interlace as "features not yet implemented" and
  hands them to this one. This plan's P2 sprite flags are the check mode's first data on the
  SNES.
- `PLAN-render2d.md`: render2d's translation (`drawSnesTo`) and style rules. Every phase of this
  plan must say how render2d keeps up.
- `PLAN-poly-3d.md` Phase 5: the PS1-style SPU. This plan's A line (DSP sound) can share sample
  playback and the host-side sink with it.

## Background

ROSIE recreates the console's **rules and limits**, not its CPU. `packages/snes` currently has:

- Memory: 64 KiB VRAM, 256-colour BGR555 CGRAM, an OAM of 128 sprites (544 bytes in the
  hardware format).
- Picture: BG modes 0/1/3/7 with their priority tables, 2/4/8bpp tiles, main / sub screen,
  colour math, master brightness, mosaic, two windows and their combining logic, colour window.
- HDMA: expressed as "per-line data" (scroll, fixed colour, brightness, the Mode 7 matrix, CGRAM,
  window, main / sub screen).
- Mode 7 helpers (`SnesMode7.ts`), the limit of 32 sprites / 34 8-pixel slivers per line.
- Sound: `VirtualSnesAudio` is a command model (one music track, a sound effect taking some
  voices), with no SPC700 / DSP. The host-side `ChipAudioSink` can play sampled instruments and
  add echo, but only as an approximation.

The header of `VirtualSnesPpu.ts` states what is not done: hi-res modes 5/6, offset-per-tile
(modes 2/4/6), interlace, direct colour, EXTBG, sprite range / time-over flags (only counts).
Reading the code turned up one more: **HDMA cannot change the BG mode**, so the very common
screen "Mode 7 ground on top, mode 1 status bar below" cannot be made now (`depthTable` is
computed once per frame).

Rough estimate: about 70% of the picture, about 20% of the sound (a command model, without the
DSP's sound character).

## Goals and non-goals

Goals:

- Complete the PPU's picture features: direct colour, EXTBG, HDMA mode changes, sprite range /
  time-over flags, offset-per-tile (modes 2, 4, 6), hi-res (modes 5, 6 and pseudo hi-res),
  interlace.
- An optional DSP-style sound path: BRR samples, ADSR / GAIN, pitch, noise, pitch modulation,
  echo and the 8-tap FIR, all in integer arithmetic and testable in Node with PCM hashes.
- Every item is **off by default**: for games that do not use the new features, snapshots,
  hashes, tapes and golden tests are completely unchanged.
- render2d keeps up with every new mode: `drawSnesTo` and `SnesRenderer` match pixel for pixel.
- File lengths stay within the limits in `CLAUDE.md`: split `SnesRenderer.ts` first, then add
  features.

Non-goals (explicitly not done):

- **65816 CPU emulation**, instruction timing, ROM loading, memory mapping. Games stay TypeScript
  step functions.
- **SPC700 emulation** and `.spc` file playback. The DSP is data-driven (register writes per
  tick) and runs no SPC700 program.
- **DMA / HDMA timing**: no cycles, no writes in the middle of a scanline, no time model of "how
  much can be transferred in vblank" (a transfer budget belongs with N12 in `PLAN-limits.md`).
- A `$21xx` register-level API. ROSIE's PPU has always been "fields and typed arrays", and this
  plan does not change that direction.
- Enhancement chips (Super FX, SA-1, DSP-1, ...), open bus, full reproduction of hardware bugs
  (for example Mode 7 edge errors at certain scroll values), unless the public documents are
  very clear about them and they are cheap.
- Pixel-by-pixel comparison with real hardware. There is no real hardware or emulator here to act
  as an oracle; behaviour follows the public documents (fullsnes, anomie's documents), and the
  tests lock in our reading of them.

## Common principles: how the default stays unchanged

The earlier features (windows, wide screen) already used the same approach; this plan follows
it:

1. **New register fields have the hardware's default values** (all "off"), and are written into
   the snapshot only when they differ from the default (like `window`, `width`, `oamXHigh`). Old
   snapshots still load, and `SNES_CONSOLE_SNAPSHOT_VERSION` is not bumped.
2. **Features that change the output size are construction options** (like `width`, `height`):
   `new SnesConsole({ hires: true })`. The size of the `RasterOutput` is fixed for the console's
   whole life.
3. **Fixes that change existing pixels** (for example the time-over drop order) are always new
   options; they do not change what `spriteLimit: true` means now.
4. **A new HDMA target** is just one more member of the union type; old data is not affected.
5. **Type widening**: `BgMode` goes from `0 | 1 | 3 | 7` to `0 | 1 | 2 | 3 | 4 | 5 | 6 | 7`.
   This is an API change: places in games that write `Record<BgMode, …>` stop compiling, and it
   goes in the CHANGELOG. All three games are checked before merging.
6. **At the end of every phase run** `npm run check` (with golden tapes); saltwind-saga's
   `golden.test.mjs` and `golden-render2d.test.mjs` must not change at all; `build:saltwind`
   stays near 163 KB (new features add nothing large on the hot path; the DSP has its own entry
   point).
7. Every phase runs `npm run api`, adds a CHANGELOG "Unreleased" entry, and updates the header
   comment of `VirtualSnesPpu.ts`, the README table and `docs/PLAN-render2d.md`. New module names
   go in `EXPERIMENTAL` in `scripts/api-report.mjs`.

## Phases

| Phase | Content                                                                    | Estimate  | Depends on |
| ----- | -------------------------------------------------------------------------- | --------- | ---------- |
| P0    | Split files: `SnesRenderer`, `VirtualSnesPpu`, `SnesStage`                 | 2 days    | —          |
| P1    | Direct colour, EXTBG, HDMA mode changes                                    | 3–4 days  | P0         |
| P2    | Sprite range / time-over flags, OAM priority rotation, hardware drop order | 2–3 days  | P0         |
| P3    | Offset-per-tile: mode 2, then mode 4                                       | 4–5 days  | P0, P1     |
| P4    | Hi-res: modes 5, 6 (with offset-per-tile), pseudo hi-res                   | 1.5 weeks | P3         |
| P5    | Interlace (BG and OBJ)                                                     | 3–4 days  | P4         |
| A1    | DSP: BRR, voices, pitch, Gaussian interpolation, ADSR / GAIN               | 1.5 weeks | —          |
| A2    | DSP: noise, pitch modulation, echo and FIR                                 | 1 week    | A1         |
| A3    | Sequence data, `AudioSink` hookup, seek and checkpoints                    | 1 week    | A2         |
| A4    | Tools: WAV → BRR, ARAM budget report                                       | 3 days    | A1         |

The picture line (P0–P5) is about 4.5 weeks; the sound line (A1–A4) about 4 weeks. The two lines
do not depend on each other and can run in parallel.

### Priorities and reasons

1. **P0 split files**: every phase changes `SnesRenderer.ts` (651 lines) and `VirtualSnesPpu.ts`
   (576 lines); without splitting first they are sure to hit the 800-line limit. After the split
   the pixel and golden tests are completely unchanged; it has the lowest risk and can be merged
   on its own.
2. **P1**: all three items are small and do not change the output size, and "HDMA mode changes"
   is a gap that keeps a common screen (Mode 7 track + status bar) from being made now; it gives
   the most to people making SNES-style games with this engine. Direct colour and EXTBG complete
   the 8bpp / Mode 7 parts.
3. **P2**: very cheap, and it immediately feeds the hardware check mode in `PLAN-limits.md`
   ("range over on line 112"); it also fixes a visible difference (which slivers time-over
   drops).
4. **P3 offset-per-tile**: a feature real games use (per-column scrolling, waves, column shifts
   in block-puzzle games); it needs a new way of handling in render2d, so it comes after P1 and
   P2, once the split and the shared per-line functions are stable.
5. **P4 hi-res**: mainly used for RPG menus and fine text. It touches `RasterOutput` (an optional
   pixel aspect), the web host and render2d's style presets, affecting the most packages, so it
   comes later. Mode 6 needs P3.
6. **P5 interlace**: games rarely use it and it has the lowest value, but after P4 it is not
   costly, so it comes last.
7. **The A line**: a large, visible gain ("it sounds like a SNES"), but also a lot of work, and
   fully independent. Suggested start: after P1 is done, in parallel with P3–P5.

After P1–P3 the picture is at about 85%; after P4 and P5 about 95% (leaving out timing-related
things).

---

### P0: split files (2 days)

Pure moves, no behaviour change. The split follows `CLAUDE.md`: split by responsibility, and in
hot loops split per line, not per pixel.

`SnesRenderer.ts` (651 lines) is split into:

| New file            | Content                                                                                                | About     |
| ------------------- | ------------------------------------------------------------------------------------------------------ | --------- |
| `SnesRenderer.ts`   | The `SnesRenderer` class: the per-line main loop, `compose`, output (`emit`, `put`)                    | 260 lines |
| `SnesSpriteLine.ts` | `snesLineLimits`, `SnesSpriteLine`, `snesSpriteLine` (P2 adds the flags here)                          | 140 lines |
| `SnesLineRegs.ts`   | `LineRegs`, `lineRegs`, `applyHdma` (made a function), `depthTable`, `LAYER_BPP`                       | 110 lines |
| `SnesBgLine.ts`     | `drawBgLine` / `drawMode7Line`: one background line into the index / prio buffers (P3 and P4 add here) | 140 lines |
| `SnesColorMath.ts`  | `windowLine`, the per-line part of `emitMath`                                                          | 130 lines |

- The per-line functions become standalone functions that take buffers (as `snesSpriteLine`
  already is), so `SnesStage` can later share them directly (P3 and P4 need this).
- The public API is unchanged: `SnesRenderer.ts` keeps re-exporting `snesSpriteLine`,
  `snesDepthTable`, `SNES_LAYER_BPP` and the other names, and `api/snes.api.md` should show no
  difference (a difference means the split went wrong). The new files are reached only
  indirectly from `index.ts`, and the "every file is reachable from an entry point" check in
  `clean-source.test.mjs` must pass.

`VirtualSnesPpu.ts` (576 lines; P1–P5 will add about 150 more) is split into:

- `SnesRegisters.ts`: register types and default values (`BgLayer`, `ObjRegs`, `ColorMath`,
  `Mode7Regs`, `WindowRegs`, `HdmaWrite`, `newWindowRegs`, `mapEntries`).
- `SnesOam.ts`: OAM packing and decoding (`hideAll`, the packing in `setSprites`, the bit
  operations of `spriteX` / `spriteY`).
- `VirtualSnesPpu.ts` keeps only the class, the checks and snapshot / restore, about 300 lines.

`SnesStage.ts` (486 lines) is split into:

- `SnesStageRows.ts`: `rows()` (HDMA turned into per-line values).
- `SnesStageTiles.ts`: decoding and caching of `bgTiles` / `bgMap`.
- `SnesStagePlanes.ts`: "planes computed line by line" (see the common render2d approach below);
  the sprite part moves here first.

Acceptance:

- `npm run check` passes in full, `api/*.api.md` shows no difference, all golden tests are
  unchanged.
- Every snes source file is within 500 lines.
- `SnesRenderer`'s performance does not regress: the measurements in `optimization.test.mjs` are
  within noise of those before the split.

### The common render2d approach: "per-line planes"

For sprites, `SnesStage` already does not translate into Stage image commands; it uses
`snesSpriteLine` to compute CGRAM indices line by line and fills a screen-sized `IndexedImage`,
one per priority. Several of this plan's new modes have no matching command in render2d
(per-column scrolling, hi-res half pixels, interlace fields). The common approach is:

- **Translate into Stage commands whatever can be translated** (the direct colour palette,
  EXTBG's two affine tilemaps, the per-segment clips of HDMA mode changes).
- **Use per-line planes for what cannot**: the `SnesBgLine` functions split out in P0 compute
  index and priority line by line and fill two `IndexedImage`s (one each for priority 0 / 1),
  placed on the matching Stage layer by depth. The pixels are then always the same as
  `SnesRenderer`'s, because the same function computes them.
- The cost is losing Stage's tilemap cache: these modes are recomputed line by line every frame.
  Only games that use these modes pay that cost.

If render2d later supports an effect natively (for example P3's `columnScroll`), that mode moves
from per-line planes to commands; the random-state tests guarantee the pixels do not change
after the switch.

---

### P1: direct colour, EXTBG, HDMA mode changes (3–4 days)

#### Direct colour

- Hardware: CGWSEL bit 0. 8bpp BGs (BG1 in modes 3 and 4, Mode 7) do not look up CGRAM; the
  pixel value `bbgggrrr` plus the tilemap entry's 3 palette bits make up a BGR555 colour directly
  (r = rrr·4 + p0·2, g = ggg·4 + p1·2, b = bb·8 + p2·4; Mode 7 has no palette bits). Pixel value
  0 is still transparent.
- API: `ppu.directColor = false`. The snapshot writes `directColor: true` only when it is `true`.
- renderer: the line buffer does not change from `Uint8Array` to 16 bits (that would touch the
  default path). Instead the 8bpp layer gets an extra palette-bit buffer, `compose` remembers the
  source layer (it already has `mainSource`), and `emitMath` converts the colour only when the
  source is a direct colour layer. When off, this adds one branch; the hot loop is unchanged.
- render2d: Mode 7's direct colour is a fixed 256-colour `Palette` (computed by the formula).
  Modes 3/4 have 8 sets of palette bits, and a Stage `Palette` has at most 256 colours, so the
  tilemap is split by palette bits into up to 8 commands, each with its own 256-colour palette,
  drawing only its own set's cells. If that is too complex, use per-line planes first.
- Style: no effect on `STYLE_SNES*` (colours are still BGR555).

#### EXTBG

- Hardware: SETINI bit 6. In Mode 7, BG2 uses the same Mode 7 plane as BG1; pixel bit 7 is the
  priority and the low 7 bits are the colour. The priority table gets one more variant:
  `OBJ3 OBJ2 BG2H OBJ1 BG1 BG2L OBJ0`. BG2's mosaic uses BG2's own flag.
- API: `ppu.extBg = false`; the snapshot likewise writes it only when on.
  `depthTable(mode, bg3Priority, extBg)`.
- renderer: `drawMode7Line` already computes each pixel's plane coordinates; with EXTBG the same
  pass writes BG2's buffer (`& 0x7f` and `>> 7`), with no extra pass.
- render2d: BG2 is another affine tilemap; tile decoding splits it into H / L tilesets by bit 7
  (colour `& 0x7f`), placed at two depths.
- Use: shadows on Mode 7 ground, layering for a sense of depth.

#### HDMA mode changes

- On the hardware BGMODE can be changed per line by HDMA; this is the standard way to do "Mode 7
  on top, status bar below".
- API: `HdmaWrite` gets `{ line, target: 'mode', mode: BgMode, bg3Priority?: boolean }`, and also
  `{ line, target: 'bgRegs', bg, tilemap?, chars? }` so the status bar can switch tilemap / tile
  addresses (status bars usually use their own tilemap).
- renderer: `LineRegs` gets `mode`, `bg3Priority`, and each layer's `tilemap` / `chars`; the
  depth tables and bpp tables are cached per mode (at most 8 + 8 tables), and looked up on a line
  change, not recomputed.
- render2d: line segments with different modes become separate clips (`perScreens` already uses
  clips for main / sub changes); each segment uses its own depth and tilemap commands.
- Acceptance: a synthetic screen of "112 lines of Mode 7 on top, 112 lines of mode 1 below" is
  the same from the renderer and from `drawSnesTo`, and each segment equals the screen drawn
  with "that mode for the whole frame".

Tests (the new `tests/synthetic/snes-modes.test.mjs`):

- Direct colour: each palette bit and colour bit maps to an exact BGR555 value; pixel 0 is
  transparent; Mode 7 has no palette bits; colour math works as usual on the converted colour.
- EXTBG: bit 7 decides front or back, and the interleaving with the four sprite priorities
  follows the table; when off, BG2 does not appear in mode 7.
- HDMA mode changes: as above; old HDMA data behaves the same.
- Snapshot: the default snapshot JSON is identical, character for character, to before the
  change (a stored fixture is compared); with the features on, it round-trips.
- The random-state test in `render2d-snes.test.mjs` adds all three items to its random state.

### P2: sprite range / time-over flags (2–3 days)

Hardware (STAT77):

- **range over**: more than 32 sprites are found in OAM for a line.
- **time over**: the 32 sprites chosen need more than 34 8-pixel slivers.
- The hardware's evaluation starts at the "first sprite" (OAMADD / 2 when OAMADD's priority
  rotation is on, otherwise 0) and looks onward for 32. Slivers are **loaded from the last entry
  of the list towards the front**, so on time over the slivers dropped are those of the sprites
  at the **front of the list** (low OAM numbers, drawn frontmost). ROSIE currently drops those at
  the back.
- Details mentioned in the public documents (for example that a sprite at X = −256 counts
  towards range) are checked again before implementing, and done only when we are sure.

API:

- The flags are renderer output, not game state (a game's sim cannot read the renderer anyway):
  ```ts
  renderer.spriteFlags; // { rangeOver: boolean; timeOver: boolean; lines: Uint8Array }
  // lines[y]: bit 0 = range over on this line, bit 1 = time over
  ```
  `droppedSprites` stays, with the same meaning. `SnesStageDraw` has the same field.
- Priority rotation: `ppu.obj.firstSprite = 0` (0..127); the snapshot writes it only when not 0.
  This changes pixels (who is in front), so the default 0 equals the current behaviour.
- Hardware drop order: `SnesConsole.spriteDropOrder: 'rosie' | 'hardware'`, default `'rosie'`
  (current behaviour). `'hardware'` is written into the console snapshot (only when not the
  default). With `spriteLimit: false` the two are the same.
- Debug overlay: `SnesDebugViews` gets a "sprites / slivers per line" view, with lines over the
  limit marked red, for the hardware check mode in `PLAN-limits.md`.

Tests:

- 33 sprites on one line: `rangeOver`, `lines[y] & 1`; 32 do not set it.
- 35 slivers: `timeOver`; with `'hardware'` the slivers dropped are from the front of the list
  (the drawing shows the sprites behind showing through), with `'rosie'` the same as now.
- `firstSprite = 5`: sprite 5 is frontmost, numbers 0–4 go to the back.
- With the default settings all existing snes tests and golden tests are unchanged.

### P3: offset-per-tile (mode 2, then mode 4) (4–5 days)

Hardware (details per fullsnes, each checked before implementing):

- **mode 2**: BG1 and BG2 are both 4bpp, with the same priority order as mode 3. BG3 is not
  shown; its tilemap is an "offset table": BG3's scroll decides which part of the table is read;
  screen column n (n ≥ 1; the leftmost column does not use it) reads the horizontal offset from
  the table's first row and the vertical offset from its second row. Bits 13 / 14 of an entry say
  whether the offset applies to BG1 / BG2; the horizontal offset replaces the coarse part of the
  scroll (the fine 3 bits keep the original scroll's), and the vertical offset replaces the whole
  vertical scroll.
- **mode 4**: BG1 8bpp, BG2 2bpp, only one row of offsets; bit 15 selects whether the entry is
  horizontal or vertical. Mode 4's 8bpp layer also takes P1's direct colour.
- **mode 6**: done in P4 (hi-res + offset-per-tile).

API:

- `ppu.mode = 2` or `4`; the offset table is simply the tilemap and scroll of `ppu.bg[2]`, as on
  the hardware, with no separate field.
- Helpers (new file `SnesOffsetPerTile.ts`):
  ```ts
  // The offset for one column; returns the word to write into the BG3 tilemap
  optEntry({ x?: number; y?: number; bg1?: boolean; bg2?: boolean }): number;
  // Writes each column's offset into the table: columns[n] is screen column n (mode 2 writes two rows, mode 4 one)
  writeOffsetColumns(ppu, columns: readonly { x?: number; y?: number }[], o: { bg1?: boolean; bg2?: boolean }): void;
  ```
- `LAYER_BPP` and `depthTable` add modes 2 and 4.

renderer: `SnesBgLine` gets `drawOptLine`: it first reads the offset row this line uses (once per
line, into a small array of 32 + 1 columns), then draws column by column (one span per 8 pixels).
Split per span, not per pixel. A wide screen (up to 640 wide) has at most 81 columns, and the
offset table still fits (BG3's map is at least 64 columns wide).

render2d:

- The first step uses per-line planes: the pixels are always the same, and render2d needs no
  change.
- The second step (optional, evaluated separately): a native `columnScroll` for render2d's
  tilemap (one column per 8 pixels, one set of values per row). This is a new render2d feature,
  so:
  - `StyleEffect` gets one more value, which `STYLE_NES` / `STYLE_NES_STRICT` do not allow (or
    report on check), so the **STRICT guarantee** still holds: a frame that uses it is never
    treated as convertible with `stageToNes`.
  - `StageGl` must support it too, or explicitly fall back to `SoftwareRenderer`.
  - When it is not set, the StageFrame is unchanged and render2d's golden tests are unchanged.

Tests:

- Small hand-computed screens: a single column offset, BG1 only, BG2 only, the leftmost column
  not affected, the fine scroll kept, the vertical offset replacing the whole scroll, BG3 scroll
  changing where the table is read, mode 4's bit 15.
- A slow, per-pixel reference implementation written in the test (a direct translation of the
  documents), compared with the renderer pixel by pixel on random states.
- `render2d-snes` random-state adds modes 2 and 4.
- With HDMA: per-line BG1 scroll changes still affect only the fine offset.

### P4: hi-res modes 5, 6 and pseudo hi-res (1.5 weeks)

Hardware:

- **mode 5**: BG1 4bpp, BG2 2bpp; **mode 6**: only BG1 4bpp, plus offset-per-tile (BG3 is the
  offset table).
- The screen is 512 pixels wide. In hi-res, tiles are always 16 pixels wide (with the 8×8
  setting they are 16×8, using tiles n and n + 1).
- Each 256-unit pixel is split into two half pixels: even columns come from the sub screen, odd
  columns from the main screen.
- **pseudo hi-res** (SETINI bit 3): any mode can interleave main / sub into a 512-wide output.
  Games use it for "transparency" effects (on a TV the two columns blur together).
- Sprite, window and mosaic coordinates are still in 256 units. The details of colour math in
  hi-res (each half pixel's operands) follow the public documents and are listed under risks.

How `RasterOutput` holds 512 wide (the biggest design question):

- Approach: `new SnesConsole({ hires: true })`. The frame width becomes `2 × width` (256 → 512;
  a 640 wide screen → 1280, exactly Stage's limit of 1280). `RasterOutput.width` is 512, and the
  host draws as usual.
- In a hi-res console, lines using a normal mode (0–4, 7) draw each pixel twice. So a game can
  use mode 1 normally and, when opening a menu, use HDMA (P1's `'mode'` target) to switch the
  lower half to mode 5 for fine text. Test: a mode 1 screen in a hi-res console = the normal
  console's screen with each column duplicated.
- **pixel aspect**: 512×224 pixels are not square. Add an **optional** field
  `pixelAspect?: number` (width / height, 0.5 for hi-res) to core's `RasterOutput`. Web's
  `CanvasOutput` / `fitCanvas` multiply the CSS width by it when the field is present. Outputs
  without the field behave as before. This is a core API change: it goes in the CHANGELOG and
  needs `npm run api`; it only adds an optional field and affects no existing output.
- Approach not taken: keep 256 wide and average the two half pixels. That looks like a TV, but
  fine text blurs and hi-res loses its point; and the average is a new colour, no longer an exact
  BGR555 value. A "TV effect" can be done on the host side without affecting the state.
- `hires` is written into the PPU snapshot (only when on); restore throws if it does not match
  the construction option, as with `width`.

renderer:

- The output loop becomes "output 1 or 2 pixels per 256-unit pixel"; `emitMath` is split into
  two per-line functions, normal and hi-res (no check added per pixel on the normal path).
- The mode 5/6 BG per-line functions fetch tiles directly at 512 resolution (16-pixel-wide
  tiles). Main and sub are each composed 512 wide, then interleaved.
- The line buffer size goes from `SNES_MAX_WIDTH` (640) to 1280; only hi-res consoles allocate
  the large one.

render2d:

- The Stage size is the frame size (512×224). Commands for normal modes scale X by two with
  `stage.view` (or multiply coordinates by two during translation); it needs checking whether
  render2d already supports X scaling of tilemaps; if not, all of hi-res uses per-line planes.
- Modes 5/6 and pseudo hi-res use per-line planes (interleaving main and sub is something
  Stage's composite cannot do).
- Style: a new `STYLE_SNES_HIRES` = `STYLE_SNES` with the resolution changed to 512×224 /
  512×239 (after P5 add 512×448 / 512×478), `colorsPerTile` 16 (hi-res is at most 4bpp),
  `backgroundLayers` 2. `STYLE_SNES` / `STYLE_SNES_STRICT` are unchanged.

Tests (the new `tests/synthetic/snes-hires.test.mjs`):

- mode 5: 16-pixel-wide tiles, odd / even columns from main / sub, sprites in 256 units (an
  8-pixel sprite takes 16 output pixels), window edges in 256 units.
- mode 6: offset-per-tile applied to hi-res columns (a column is 16 output pixels wide).
- pseudo hi-res: mode 1 + sub screen interleaved.
- Normal modes in a hi-res console = each column duplicated; HDMA switching from mode 1 to mode 5.
- Wide screen 640 + hi-res = 1280 wide.
- `pixelAspect`: `CanvasOutput`'s CSS width; without the field the web tests are unchanged.
- `render2d-snes` random-state: modes 1, 5 and 6 in a hi-res console.

### P5: interlace (3–4 days)

Hardware:

- SETINI bit 0 (screen interlace): each frame alternates odd and even fields, and the picture
  becomes 448 lines (478 with overscan). In modes 5/6 the BG reads different lines in each field,
  so vertical resolution really doubles; in other modes the same picture is simply drawn once in
  each field.
- SETINI bit 1 (OBJ interlace): sprites draw only half their lines in each field, so they look
  half as tall.

Approach:

- `new SnesConsole({ interlace: true })`: the frame height becomes `2 × height` (224 → 448, at
  most 360 → 720, exactly Stage's limit).
- Each render draws **the two fields woven together** (weave): output line 2y + f is line y of
  field f. The result is one fixed image that does not depend on whether the frame number is odd
  or even, and does not flicker in tests.
- `ppu.bgInterlace` / `ppu.objInterlace` (default `false`) are registers that can be switched on
  and off; the `interlace` construction option only decides the output height. Normal modes in an
  interlace console draw each line twice (symmetrical with hi-res drawing each column twice).
- HDMA's `line` is still the field's line number (0..223), as on the hardware.
- No "draw only one field per frame" flicker mode (see open questions).

render2d: modes 5/6 + interlace use per-line planes; commands for normal modes scale Y by two.
`STYLE_SNES_HIRES` adds 512×448 / 512×478.

Tests: in mode 5 interlace, the BG's odd and even lines read different tile rows; with OBJ
interlace sprites are half as tall; normal modes in an interlace console = each line duplicated;
hi-res + interlace = 512×448.

---

### The A line: DSP-style sound (about 4 weeks, can run in parallel with the picture line)

#### Direction

- **No SPC700 emulation**. The game (or a tool) provides "DSP register writes per tick" or a
  higher-level note sequence; the DSP itself computes in integers following the public
  documents.
- **The truth of the game state is still the command model**: `VirtualSnesAudio`'s "which music
  track, which frame it has reached, which sound effect, which voices it takes". This part is
  already in the snapshot and already deterministic.
- **The DSP is a pure function of (song data, frame position)**: the same input gives
  bit-identical PCM on any machine. So it does not need to be in the console snapshot: after a
  rewind, rollback or restore, `AudioSync` calls `startMusic` again with the new position, and the
  sink computes from a checkpoint up to that position.
- The default is unchanged: `ChipAudioSink` stays the default; the API and snapshot of
  `VirtualSnesAudio` do not change. The DSP is a separate entry point `@rosie-engine/snes/dsp`,
  and games that do not use it do not bundle it (`build:saltwind` is unchanged).

#### A1: BRR, voices, pitch, ADSR / GAIN (1.5 weeks)

- The `SnesDsp` class: 8 voices, 64 KiB ARAM (`Uint8Array`), a field version of the 128
  registers (fields and typed arrays as in the PPU, not addresses). Output is 32 kHz, 16-bit
  stereo.
- **BRR**: 9-byte blocks (header: shift 4 bits, filter 2 bits, loop, end), 16 samples, four
  prediction filters, all integer adds, subtracts and shifts, with truncation and saturation as
  in the documents. Sample directory (DIR), loop addresses, end / loop flags (ENDX).
- **pitch**: 14 bits, 0x1000 = original speed; 4-tap Gaussian interpolation with a 512-entry
  coefficient table. The table is a hardware constant: computed by an offline script and
  committed as a `src/content`-style data file (the sim rules forbid `Math.exp` at run time). For
  the table's source and licence, see risks.
- **envelope**: ADSR (attack 4 bits, decay 3, sustain level 3, sustain rate 5) and GAIN (direct
  value, linear increase / decrease, bent increase, exponential decrease), an 11-bit envelope,
  and a table of counter periods for 32 rates.
- Key on / key off, voice volume (left and right, signed), main volume.
- **Samples per frame**: 32000 / 60.0988 ≈ 532.46; an integer accumulator decides 532 or 533 per
  frame, and the count for frame n depends only on n (an integer version of
  `floor((n + 1)·K) − floor(n·K)`), so computing from any position lines up.
- Tests (`tests/synthetic/snes-dsp.test.mjs`): one hand-computed BRR block for each of the four
  filters; loop and end; sample stepping at pitch 0x1000 / 0x2000 / 0x0800; the sum of each set
  of four entries in the Gaussian table; the length of each ADSR stage (in samples); each GAIN
  mode; a fixed FNV hash of 10 seconds of output.

#### A2: noise, pitch modulation, echo and FIR (1 week)

- noise: a 15-bit LFSR, 32 rates, replacing the voice's sample.
- pitch modulation: voice n's pitch is modulated by voice n − 1's output.
- echo: delay EDL × 16 ms (2 KiB of ARAM per step, at most 240 ms, 30 KiB), feedback EFB, an
  8-tap FIR (signed 8-bit coefficients), per-voice EON, echo volume. The echo buffer **really is
  written in ARAM**, so samples and echo compete for the same 64 KiB; this is an SNES limit, and
  A4's budget report checks it. FLG's echo write disable, mute and reset.
- Tests: the response of a single impulse through the echo (delay position, FIR coefficients
  applied, feedback decay); FIR saturation; behaviour when the echo buffer overwrites samples
  matches the documents; the noise period.

#### A3: sequence data and the `AudioSink` hookup (1 week)

- **Sequence format** (`SnesSong`, plain data that can live in a game's `src/content`): tick
  rate, instruments (BRR sample + ADSR + default volume), each voice's note events (pitch,
  length, volume, pan, echo on / off), loop point. `SnesSequencer` turns it into DSP writes per
  tick. This is not an SPC700 driver, only a data format.
- **Sound effects**: the same format, played on the voices given by `SnesSfxRequest.voices`;
  `mutedChannels` silences those voices of the music, with the same meaning as now.
- **Hooking up `AudioSync`**: the `AudioSink` interface does not change. The seconds in
  `startMusic(track, offsetSeconds)` are computed as `position / fps`; the sink converts back to
  a frame position (rounding gives the exact value), then to a sample position.
- **seek**: computing from the start up to the position is too slow (3 minutes × 32 kHz). The
  sink saves a copy of the DSP state (ARAM + registers + voice state, about 70 KB) every few
  seconds as a checkpoint, only in host memory, not in the game state.
- **Host side**: `packages/web` may depend only on core, so web gets a general `PcmStreamSink`
  that takes a structurally typed `PcmSource` (`seekMusic`, `startSfx`,
  `render(left, right, count)`) and plays it with segmented scheduling in Web Audio.
  `@rosie-engine/snes/dsp` provides `SnesDspSource`, which implements this shape. web does not
  import snes, and the layer rules are unchanged.
- Tests: output after a seek from a checkpoint = output computed from the start to the same
  position (sample by sample); `mutedChannels` zeroes the given voices; two runs, and Node and the
  browser (where possible), give the same PCM hash; after a restore, `AudioSync` makes the sink
  replay from the correct position.

#### A4: tools (3 days)

- `encodeBrr(pcm: Int16Array, o?: { loopStart?: number }): Uint8Array`: an integer BRR encoder
  that tries all four filters and shifts for each block and keeps the one with the smallest
  error; the result is deterministic (same input, same output).
- A WAV → BRR command (a build tool of the same kind as `rosie-pack`), which can downsample.
- ARAM budget report: whether samples + directory + echo buffer fit in 64 KiB, listing how much
  each takes when they do not. This is the sound counterpart of the hardware check mode in
  `PLAN-limits.md`.
- Tests: the encode-then-decode error is within expectations; loop points align to 16 samples;
  the numbers in the budget report.

#### Not done in the A line

- `.spc` file playback (needs an SPC700).
- Putting the DSP state in the console snapshot for sample-accurate rollback. Determinism is
  already guaranteed by "pure function + command model"; putting it in the snapshot would only add
  70 KB to every frame's snapshot.
- Sharing a DSP core with the PS1's SPU. The two have different ADPCM formats and envelopes; the
  only shareable part is the host-side `PcmStreamSink`.

---

## render2d and style rules at a glance

| Item               | `SnesStage` translation                                         | Needs a new render2d feature?                  | Style preset                      |
| ------------------ | --------------------------------------------------------------- | ---------------------------------------------- | --------------------------------- |
| direct colour      | Mode 7: fixed palette; mode 3/4: commands split by palette bits | No                                             | Unchanged                         |
| EXTBG              | A second affine tilemap, H / L tilesets                         | No                                             | Unchanged                         |
| HDMA mode changes  | Clips by line segment, each with its own depth and tilemap      | No                                             | Unchanged                         |
| sprite flags       | `SnesStageDraw.spriteFlags`                                     | No                                             | `spritesPerLine` already exists   |
| offset-per-tile    | Per-line planes first                                           | Optional: `columnScroll` (STRICT disallows it) | Unchanged                         |
| hi-res 5/6, pseudo | Per-line planes; normal-mode commands scale X by two            | Maybe (tilemap X scaling, P4 checks first)     | New `STYLE_SNES_HIRES`            |
| interlace          | Per-line planes; normal-mode commands scale Y by two            | Maybe (as above)                               | `STYLE_SNES_HIRES` adds 448 / 478 |

Every phase adds its new state to the random-state test in `render2d-snes.test.mjs`, and
confirms that `stage-to-nes.test.mjs` (the STRICT guarantee) is not affected.

## Common conditions for tests and acceptance

- New synthetic tests use only synthetic data (the rule of `tests/synthetic`).
- "Default unchanged" tests: a default PPU / console snapshot JSON fixture saved before the
  changes must stay identical, character for character, in every phase; an FNV hash of the
  default render is stored too.
- The golden tapes (four games) are not re-recorded in any phase. If a phase needs a
  re-recording, the default behaviour has been changed, and that must be fixed.
- Coverage stays at lines 95, branches 90, functions 90.
- Every new file has a header comment; functions within 60 lines (limit 100), files within 500
  lines (limit 800).

## Risks

- **Differences between the documents and real hardware**: hi-res colour math, column alignment
  in offset-per-tile, the time-over drop order, BRR truncation and the Gaussian table can only
  follow the public documents. There is no oracle, so the tests can only lock in our reading.
  Response: for each doubtful detail, write its source in a code comment and list it in this
  plan's open questions; make only what we are sure of the default hardware behaviour, and the
  rest options.
- **Hardware constants such as the Gaussian table**: the 512 coefficients are numbers measured on
  real hardware. Confirm that putting them in the repo as data raises no licence issue;
  otherwise generate an approximate table from a mathematical formula with an offline script
  (marked "approximate"), or offer linear interpolation as an alternative.
- **Hi-res's impact on the host and render2d**: `pixelAspect` is a public core API; web host
  scaling, `DebugOverlay` and `scripts/demo-media.mjs` all need a look. Response: before P4
  starts, do a small spike to confirm whether render2d can scale tilemaps in X and whether web's
  CSS scaling is clean.
- **Performance**: hi-res + wide screen is a per-pixel workload of 1280×224, about five times
  that of 256×224; per-line planes in render2d are recomputed every frame. Response: measure
  `optimization.test.mjs` in every phase; allocate the hi-res line buffer only in hi-res
  consoles.
- **Type widening (`BgMode`)** makes games that use `Record<BgMode, …>` fail to compile.
  Response: build the three games before merging P1 / P3, and state it in the CHANGELOG.
- **DSP real-time behaviour in the browser**: an integer DSP at 32000 × 8 voices per second
  should run fine in JS, but Web Audio scheduling on the main thread may stutter. Response: A3
  first uses segmented `AudioBufferSourceNode`s, and switches to an AudioWorklet only if there
  are problems (that needs another module file and a change to the bundle settings).
- **Scope creep**: every phase has the temptation to "make it more accurate while we are at it"
  (for example Mode 7 edge bugs, DMA timing). Response: do only the items listed in this plan,
  and record the rest under open questions.

## Open questions

- Should `pixelAspect` go in core's `RasterOutput`, or only in `SnesConsole`, read by the web
  host through duck typing? The former is cleaner, but is a core API change.
- Must `hires` / `interlace` be construction options, or may they be switched while running
  (the output size would change)? Suggestion: construction options, because the size of a
  `RasterOutput` has always been fixed.
- Should interlace offer a "draw only one field per frame" mode (it would flicker, closer to real
  hardware)? Suggestion: no, or only as a host-side effect.
- Should offset-per-tile get a native `columnScroll` in render2d, or always use per-line planes?
  It depends on whether a game really needs it in render2d.
- Should the hardware time-over drop order become the default in some preset (for example a
  future `limits: 'strict'`)?
- Should the DSP sequence format be custom, or a subset of some existing tracker format (for
  example reading only the note / instrument / volume columns)? The latter has tools available,
  but the format's licence and complexity need checking.
- Should the A line be tried in saltwind-saga first (a new host option, golden unchanged)?
  Suggestion: after A3, make a small demo, then decide whether to replace `ChipAudioSink`.
