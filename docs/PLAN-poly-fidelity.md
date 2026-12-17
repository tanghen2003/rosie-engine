# Plan: make poly a 32-bit era virtual console

Status (2026-12-13):

- F1 done (branch `poly/f1-hardware-check`): `HardwareCheck`, `PolyLimits`, `POLY_LIMITS_STRICT` /
  `POLY_LIMITS_LOOSE`. Measurements of the four demos under strict
  (`node scripts/poly-hardware-report.mjs`): Harbor Night peaks at 505 primitives and a fill of
  470,000, with no violations; Lantern Duel peaks at 1,216 and uses the fog `mix`; Cinder Tide peaks
  at a fill of 740,000 (16 frames over budget; its 320-wide background sprites wrap around inside
  the texture, like the hardware's 8-bit u, which is not a violation); Moonlit Gallery peaks at
  6,001 (a stress scene for show) and has every kind of violation, which is exactly what it is there
  to show. The budget stays at 3,000 triangle equivalents and a weighted fill of 560,000 per frame
  (open question 6 is settled on this).
- F2 done (branch `poly/f2-strict`): the `enforce` mode (primitives, polygonSize, screenRange),
  `POLY_LIMITS_HARDWARE` (strict plus the hardware's own size and coordinate behaviour),
  `quadSplit: 'hardware'`. `POLY_LIMITS_STRICT` stays all `check`; enforce needs a `HardwareCheck`
  running for that frame, like render2d's style.
- F3 done (branch `poly/f3-vram`): `VramLayout`, `packVram` (in `VramLayout.ts`, not `PolyImport`:
  it needs no image decoding, so it works at run time and at build time), `PolyTexture.vram`, the
  hardware check's `vram` rule. The textures of all four demos fit in VRAM. Added after review: a
  texture that carries its own `vram` position is checked at that position (page crossing, overlap);
  without `double`, double buffering up to 256 lines and single buffering for interlaced high
  resolution; the check's cache is keyed by the texel array, the colour table and the position, not
  the texture object; `PixelFont`'s glyph sheet counts towards VRAM.
- The F4 decision gate was measured after F3 and **passed**: the direct path takes 3.5–5.7 ms, the
  command list with the decode cache 3.6–5.7 ms, 0.3–3.9% slower (the gate is 15%), the same pixels,
  1,080 primitives per frame; with 64×64 copy-on-write blocks, a snapshot while changing the CLUT
  every frame is 8 KiB and under 0.01 ms (the gate is 1 ms and 64 KiB). Storing the drawn 320×240
  frame as well makes it 200 KiB and 0.09 ms, so the frame area stays out of the snapshot by
  default, and only games that keep the frame store it. By priority F4 comes after F5 and F6.
- F5 done (branch `poly/f5-2d`): `polyline`, `quad2d`, `semi` and `fill` for `rect`, `TileLayer2d`,
  `renderer.drawAt` (the plan's `ot2d`, renamed to make its use clearer).
- F6 command model and mixer done (branch `poly/f6-audio`): in `@rosie-engine/poly/audio`,
  `VirtualSpu`, `BlockAdpcm` (five filters), `envelopeAt` (ADSR is a pure function of time and
  stores no phase or value, so restore and seeking need no rebuild), `SpuReverb`, `SpuMixer`
  (interpolation is nearest sample and linear for now; 4-point interpolation waits until it is
  needed), `scripts/poly-adpcm.mjs`. When sound memory is full, `load` throws (it does not fit, as
  on the hardware), so there is no separate `soundRam` report rule. The PCM path (core's `PcmSink`,
  web's `PcmAudioSink`) changes core and web and comes later, once the API is settled.
- F4 done (branch `poly/f4-console`): in `@rosie-engine/poly/console`, `VirtualGpu`, `GpuVram`,
  `GpuTextures` (the decode cache), `GpuMask`, `PolyConsole`, `vramPicture`. Where it differs from
  the plan: there is no separate `GpuCommandList` recording; `begin()` returns a `Framebuffer15`
  that stands for the draw area, drawing uses the same functions, and `end()` writes back to VRAM. A
  present cannot read back anyway, so recording commands and then running them makes no visible
  difference and copies every vertex once more. Textures and masks go through a hook on
  `Framebuffer15.gpu` (null on the direct path, so pixels do not change), so `PolyRenderer` does not
  need to split out `PolyEmit.ts`. The mask bit uses "mark first, settle at the next primitive",
  leaving the span loop unchanged; it costs only when a mask is used. Moonlit Gallery's whole bot
  run goes through the console path, and the frame hashes match `expected.json`.
- F7 done (branch `poly/f7-showcase`): Harbor Night's hardware panel (strict report, primitives and
  weighted fill per frame, VRAM view, switches for the quad diagonal / near plane / fog / dither,
  which only change the picture's `view` and stay out of the tape) and sound card (`VirtualSpu` +
  `SpuMixer` played through Web Audio, without core's `PcmSink`: the demo's host queues its own
  AudioBuffers); the README's "what poly simulates / does not simulate" table;
  `docs/media/harbor-night-vram.png`. Across browsers: the test tune's hash is `d620b517` in both
  Node and Chromium (the built-in browser); Firefox and Safari cannot be opened automatically on
  this machine, are not compared yet and are left for a manual check.
- F8 done (branch `poly/f8-divide`): `RendererOptions.divide: 'exact' | 'table'`, `divideTable`. The
  reciprocal table copies no hardware data: a formula computes its 257 entries at load time, and the
  looked-up value is refined by two Newton steps; it is at most 2 units off the exact value (1.16),
  and closer than half the focal length it saturates at `DIVIDE_MAX` (just under 2.0). The default
  is `'exact'`, so no picture changes; Harbor Night's panel gets one more switch.
- F6's PCM path done (branch `poly/f9-pcm`, which depends on the shared
  `core/pcm-source-pixel-aspect`): it uses core's `PcmSource` and web's `PcmStreamSink`, with no
  extra `PcmSink`. `SpuPcmSource` takes the game's `VirtualSpu` and makes a copy for playback (not
  in the state, not in the snapshot), and the copy counts its own frames. As soon as the game's SPU
  changes (`VirtualSpu.changes`), the copy takes the state again and shifts each voice to the frame
  about to be mixed: the sink computes about six frames ahead, so a note pressed at that moment
  plays in full from the start, held sounds go on, and the reverb does not break off. A seek (each
  music change in AudioSync, a restore, the sink correcting drift) only shifts the voices again and
  keeps the reverb tail. Harbor Night's sound card now goes through `PcmStreamSink` and `AudioSync`.

Related plans:

- `PLAN-poly-3d.md`: the original 3D plan. Phase 1 (VirtualGpu) and Phase 5 (VirtualSpu) were never
  done; this plan plans those two again.
- `PLAN-poly-effects.md`: P1–P7 are done, and its conclusion then was "no VirtualGpu". This plan
  reviews that decision again (see "Should we build VirtualGpu").
- `PLAN-limits.md`: the optional NES / SNES hardware limits and the "hardware check". This plan uses
  the same limit names, modes and report format.
- `spikes/poly-phase0/RESULTS.md` (removed, see commit `e532eda`): the baseline for performance and
  determinism.

## Background: where things stand

The conclusion of a fidelity check: poly already has the "look" of 32-bit era 3D, but it is not yet
a "console".

What it has (the look of the picture):

- 4.12 integer geometry, 4096 angle units to a turn (like the geometry coprocessor of the time);
  vertices project to integer pixels, so they jitter.
- Affine texturing (textures swim on large slanted faces); an ordering table, no depth buffer
  (sorting glitches).
- A 15-bit frame with a 4×4 ordered dither; 4bpp / 8bpp CLUT textures and 15-bit direct colour
  textures, texel 0 transparent, bit 15 semi-transparent; texture window.
- Four blend modes (B/2+F/2, B+F, B−F, B+F/4); depth cue fog; ambient light plus up to 3 directional
  lights, lit per face or per vertex.
- 2D: `sprite`, `transformSprite`, `line`, `fb.rect`, `fb.dim`, `PixelFont`, `VectorFont`;
  `Billboard`, `RenderTarget`, `AnimationClip`, `PolyImport`.

What it lacks (the console itself):

| Gap                            | Now                                                                                                                                                                                |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| virtual console                | No 1024×512 VRAM, texture pages, CLUT positions, mask bit, draw / display area or GPU commands. `PolyScreen` is just one `Framebuffer15`                                           |
| render state snapshot          | None. The presenter redraws every frame, so it is usually not needed; but neither the previous frame kept by `background: null` nor a `RenderTarget`'s contents is in any snapshot |
| polygon and fill budgets       | Only counts (`faces`, `drawn`, `fb.triangles`, `fb.filled`), with no limit and no report                                                                                           |
| extensions beyond the hardware | Near plane `'clip'`, fog `'mix'` (the `texture-fog` mode), any screen size. None of them is flagged                                                                                |
| 2D                             | No line strip, no 2D flat / gouraud quads, no tile backgrounds, no 2D primitives in the ordering table, no VRAM copy                                                               |
| sound                          | None at all. No SPU-style voices, ADPCM-like samples, ADSR or reverb                                                                                                               |

A rough estimate of overall fidelity is 50–60%: the picture half is done well, the console half
(memory, budgets, sound) is close to zero.

## Goals and non-goals

**Goals**

- Make poly a "32-bit era virtual console": an optional console output with VRAM and GPU commands,
  budgets and a hardware check, SPU-style sound, and 2D features in line with the GPU of the time.
- As with the NES / SNES: reproduce the **rules and limits**, not a simulated CPU or BIOS.
- Everything new is opt-in: **with nothing set, it is the same as now**. The `expected.json` (state
  hashes and frame hashes) of the four demos (Harbor Night, Lantern Duel, Cinder Tide, Moonlit
  Gallery) and the frame hashes of the poly tests do not change.
- Keep ROSIE's promises: integer arithmetic, the same pixels on every machine, tape replay,
  snapshots, golden tests.

**Non-goals (explicitly out)**

- Simulating the MIPS CPU, the BIOS, the kernel library or any system call.
- Discs: disc formats, file systems, CD-XA streaming, CD audio tracks, load times.
- MDEC / FMV decoding and the 24-bit display mode (only video uses them).
- Memory card formats, link cables, multitap.
- The 128-bit profile (Phase 7 of `PLAN-poly-3d.md`): not in this plan.
- Cycle-by-cycle GPU / SPU timing. Budgets are "orders of magnitude", not a cycle-accurate
  simulation (see "Where the hardware numbers come from").
- Reading or writing any original format (the original file formats for textures, models, sounds and
  sequences). All data formats are ROSIE's own, only "similar" to the methods of the time.
- Public names use no vendor trademark; it is always called "32-bit era".

## Where the hardware numbers come from

There is no real hardware to compare against, so:

- Rule-like facts (VRAM 1024×512×16-bit, 256×256 texture pages, 16 / 256 colour CLUTs, the four
  blend formulas, texel × colour / 128, the 4×4 dither, 24 voices, 512 KB of sound memory, the ADPCM
  block format, how a quad splits into two triangles) follow public technical documents and become
  exact unit tests.
- Order-of-magnitude numbers (polygons per frame, fill rate) take only the order of magnitude of the
  public specs and become preset defaults that a game can change. The docs say "this is a budget,
  not a measurement".
- In the end, "does it look right" is judged by eye: each phase puts comparison pictures in
  `docs/media/` and says what to expect (swimming textures, sorting glitches, the dither pattern,
  semi-transparent overlays).

## How tests lock the behaviour

With no hardware as a reference, the tests lock "poly's own results" and "the two paths agree":

1. **Exact formula values**: blending, modulation, dither, ADPCM decoding and every ADSR step are
   asserted with hand-computed numbers (as `poly-effects.test.mjs` does now).
2. **The two paths give the same pixels**: drawing straight into `Framebuffer15` (the current path)
   and "emit GPU commands → VirtualGpu runs them" draw exactly the same pixels. Random-state tests
   check this (as in `render2d-nes` / `render2d-snes`); it is poly's version of "keep the old
   renderers": the direct path is the reference.
3. **The STRICT guarantee**: a frame with no report under `POLY_LIMITS_STRICT` always converts to
   GPU commands, fits in VRAM, and draws the same pixels as the direct path (the counterpart of
   `stage-to-nes.test.mjs`).
4. **Frame hashes**: at least one synthetic scene hash per phase; the demos' `expected.json` are
   re-recorded only after a deliberate change.
5. **Snapshot round trip**: snapshot halfway, restore, and the frame hashes and sound PCM hashes
   after that match the run without a break.
6. **Sound hashes**: the integer mixer outputs a fixed number of samples per frame; a hash chain
   over the samples goes into the golden tests like the frame hashes.
7. **Across engines**: compare hashes in Node and Chromium; the Firefox and Safari comparison owed
   since Phase 0 is made up in F7.

## Should we build VirtualGpu

`PLAN-poly-effects.md` decided "not for now, until a game really needs VRAM behaviour". This reviews
that again.

**For**

- Only then is the "console" complete: the VRAM budget, texture pages and CLUT positions were core
  limits of development at the time, and they are a layer both the NES and SNES consoles have
  (`VirtualPpu`, `VirtualSnesPpu`).
- It can be snapshotted: the GPU registers and VRAM go into the console's snapshot, so the trails of
  `background: null`, render targets and CLUT animation are all right after a rewind / rollback.
- The techniques of the time become possible: CLUT colour cycling (water, fire, warning lights), the
  mask bit (one-off masks), VRAM copies (screen transitions, split screens), display area switching
  (double buffering, 30 fps), framebuffer feedback (afterimages).
- The hardware check gets a definite "command list" to count: how many primitives per frame, of
  which kind, how many pixels filled.
- It is easy to see what it does: a VRAM viewer (drawing the 1024×512 like `PpuDebugViews` does) is
  very direct.

**Against**

- The most work (3–4 weeks), and a new hot path whose performance must be kept up.
- A 1 MB VRAM snapshot is too heavy; copy-on-write blocks are a must.
- A 4bpp texture in VRAM is 4 texels per halfword; looking them up straight from VRAM would slow the
  span loop, so it needs a "decoded cache" that is invalidated on writes.
- The API gets two levels: the three.js-style `Scene` is easy to use, GPU commands are lower level.

**Recommendation: build it, but in two steps, and as a second, opt-in path.**

1. First `VramLayout` (F3): only an allocation table and a budget, with no pixel memory. It answers
   "does it fit", costs little, and leaves the `Framebuffer15` path unchanged.
2. Then `VirtualGpu` + `PolyConsole` (F4), in a new entry point `@rosie-engine/poly/console`, so
   games that do not use it do not bundle it. `PolyRenderer` gets an "output as GPU commands"
   target; the path that draws straight into `Framebuffer15` stays the default and the reference.
3. There is a decision gate before F4 starts: after F3, measure the span loop with the "decode
   cache" (target: at most 15% slower than the direct path) and the copy-on-write snapshot (target:
   a typical frame < 1 ms, < 64 KB). If it fails, stop at F3, and the console does only allocation
   and reports.

## Phases

| Phase | Content                                                                                | Estimate  | Depends on | Priority |
| ----- | -------------------------------------------------------------------------------------- | --------- | ---------- | -------- |
| F1    | Hardware check report (report only, no behaviour change)                               | 3–4 days  | —          | 1        |
| F2    | Optional hardware behaviour and `POLY_LIMITS_STRICT`                                   | 4–5 days  | F1         | 2        |
| F3    | `VramLayout`: VRAM allocation, texture pages, CLUT positions, budget                   | 1 week    | F1         | 3        |
| F4    | `VirtualGpu` + `PolyConsole`: VRAM, GPU commands, snapshots                            | 3–4 weeks | F2, F3     | 6        |
| F5    | 2D catch-up: line strips, 2D quads, tile backgrounds, 2D in the OT                     | 1 week    | F1         | 4        |
| F6    | SPU-style sound: voices, ADPCM-like samples, ADSR, reverb, integer mixer               | 2–3 weeks | —          | 5        |
| F7    | Showcase: hardware panel, VRAM view, cross-browser hashes, README table                | 1 week    | F1–F6      | 7        |
| F8    | (Optional) geometry coprocessor details: division approximation, coordinate saturation | 3–4 days  | F2         | 8        |

About 10–12 weeks in all. F5 and F6 do not depend on the main line (F1 → F2 → F3 → F4) and can be
done in parallel.

### Why this order

1. **F1 hardware check** first: it changes no pixel, costs the least, shows how far the four demos
   are from the hardware as soon as it is done, and every later phase adds rules on top of it.
   `PLAN-limits.md` uses the same order (principle 4).
2. **F2 strict behaviour**: small and depends only on F1; once done, poly has an "authentic mode" on
   a par with the NES / SNES.
3. **F3 VRAM allocation**: adds the biggest console limit (the VRAM budget) without touching the hot
   loop, and is also F4's decision gate.
4. **F5 2D**: cheap and useful to the demos (HUD, maps, menus); it comes before F4 because it is
   worth having without VRAM.
5. **F6 sound**: a whole subsystem from scratch and the largest gain in fidelity; but it is large,
   touches the web side and has nothing to do with the picture, so it comes after the cheap picture
   items, and another person can do it in parallel.
6. **F4 VirtualGpu**: the most expensive and the riskiest; it waits until F2 and F3 show what is
   needed and the performance has been measured.
7. **F7 showcase**: packages the results; it waits until the features are complete.
8. **F8**: differs in only a few pixels, with no real hardware to compare against; the lowest gain.

### F1: hardware check report (3–4 days)

**What changes**

- New module `PolyLimits.ts`: the limit types, presets, `PolyViolation`.
- New module `HardwareCheck.ts`: collects a frame's counts, compares them with the limits at `end()`
  and produces the report.
- `Framebuffer15` gets an optional `meter` (default `null`). With a meter, `triangle`, `sprite`,
  `line`, `rect`, `dim` and `VectorFont.draw` record the primitive kind and the fill. **Record per
  primitive or per span, not per pixel**; without a meter it costs only one more `if`.
- `PolyRenderer` records when an extension is used (`clip` clipping, `texture-fog`, faces over
  1023×511, screen coordinates beyond ±1024).

**API shape**

```ts
type LimitMode = 'check' | 'enforce'; // same name and meaning as render2d's RuleMode
type PolyLimits = {
  resolution?: { mode: 'check'; sizes: readonly [number, number][] };
  primitives?: { mode: LimitMode; limit: number }; // per frame, in "triangle equivalents"
  fill?: { mode: 'check'; limit: number; weights?: FillWeights }; // pixels per frame, weighted by mode
  polygonSize?: { mode: LimitMode; width: number; height: number }; // 1023×511
  screenRange?: { mode: LimitMode; min: number; max: number }; // -1024..1023
  textureSize?: { mode: 'check'; max: number }; // 256, and uv in 0..255
  vram?: { mode: 'check'; bytes: number }; // has content only after F3
  extensions?: { mode: 'check' }; // near clip, fog mix, any screen size
};
type PolyViolation = {
  rule: keyof PolyLimits;
  count: number;
  message: string;
  x?: number;
  y?: number;
};

const check = new HardwareCheck(POLY_LIMITS_STRICT);
check.begin(screen.fb);
renderer.render(scene, camera, screen.fb);
sprite(screen.fb, hud, 8, 8);
const report: PolyViolation[] = check.end(); // one entry per rule, as in StyleChecker
```

- The report has the same shape as render2d's `StyleViolation` (`rule`, `count`, `message`, `x`,
  `y`), so a debug overlay can share it. poly cannot import render2d, so each defines its own for
  now; "Open questions" discusses moving it to core.
- "Triangle equivalents": a triangle is 1, a quad 2 (the hardware splits it in two), a sprite or
  rect 1, a line 1. Weighted fill: opaque 1, semi-transparent 2 (it has to read the background
  back), with extra weight for textures. The default weights are in the preset and can be changed.

**Defaults unchanged**: with no `meter` nothing is recorded; F1 only reports and changes no pixel.
The demo and test hashes do not move.

**Tests** (`tests/synthetic/poly-limits.test.mjs`): for each rule, one scene just at the limit and
one over it, asserting `count` and `message`; the frame hashes with and without a meter are the
same; each of the four demos runs a few frames and its report is printed in the test output (not
asserted, kept as a baseline).

**Performance**: in the bench, compare with and without a meter; one Harbor Night frame must differ
by at most 3%.

### F2: optional hardware behaviour and strict presets (4–5 days)

F1's `enforce` mode, plus a few hardware behaviours that change pixels and so can only be opt-in.

| Item                     | Hardware                                                      | Now                   | After opting in                                                      |
| ------------------------ | ------------------------------------------------------------- | --------------------- | -------------------------------------------------------------------- |
| Polygons too large       | not drawn if wider than 1023 or taller than 511               | drawn                 | `polygonSize: { mode: 'enforce' }` drops them, counted in the report |
| Screen coordinate range  | the geometry coprocessor saturates coordinates at -1024..1023 | no limit              | `screenRange: { mode: 'enforce' }` clamps them into range            |
| Quad diagonal            | four vertices v0..v3 split into (v0,v1,v2) and (v1,v2,v3)     | fan: (0,1,2), (0,2,3) | `RendererOptions.quadSplit: 'hardware'`                              |
| Primitives per frame cap | going over drops frames (the game slows down)                 | no limit              | `primitives: { mode: 'enforce' }` drops from the nearest             |

- The quad diagonal changes the direction textures swim in, a detail with a lot of "flavour".
  `Geometry` faces go "around the edges" in order, so `'hardware'` amounts to using the other
  diagonal (1,3). The default stays `'fan'`, because changing the default would change the picture
  of every demo.
- `enforce` for the per-frame cap: real hardware does not drop primitives; the frame just does not
  finish and the game slows down. But `present` must not affect the game state, so poly can only
  "drop" or "report". To simulate slowdown, the game uses core's `CycleBudget` and
  `estimateWorkload` in `step`, estimating from the sim's object counts; the docs state this split.
  The drop order: the last drawn in the ordering table (the nearest) goes first, which looks most
  like "did not finish".
- `POLY_LIMITS_STRICT`: every rule, shapes and counts at hardware values, `extensions` on.
  `POLY_LIMITS_LOOSE`: reports only the budgets, not the extensions. With no preset it is the
  current behaviour.

**How the existing extensions are handled (all kept; strict only flags them)**

| Extension                                   | Kept? | Under strict                                                                                                                                                               |
| ------------------------------------------- | ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Near plane `'clip'`                         | kept  | reports `extensions` ("near plane clipping"). `'subdivide'` is the method of the time and is not reported, but the faces it cuts count towards the primitive budget        |
| Fog `'mix'` (`texture-fog`)                 | kept  | reports `extensions`. The hardware's depth cue can only darken textures; the same effect needs a second pass (fog colour added on top), which could become an option later |
| Any screen size                             | kept  | reports `resolution`, unless it is a display mode of the time (width 256 / 320 / 368 / 512 / 640, height 240 / 480)                                                        |
| `transformSprite`                           | kept  | not an extension (the hardware draws it with two textured triangles), counts as 2 primitives                                                                               |
| `VectorFont`                                | kept  | not an extension (at the time text was drawn into a texture first and then pasted), each character counts as 1 sprite                                                      |
| Textures over 256, uv over 255              | kept  | reports `textureSize`                                                                                                                                                      |
| `background: null` keeps the previous frame | kept  | the direct path has no snapshot: reports "depends on the previous frame" (wrong after a rewind); not reported with `PolyConsole`                                           |

**Tests**: the pixels of each enforce behaviour; on a checkerboard texture `quadSplit: 'hardware'`
swims in the opposite direction to fan (counting pixels); under strict the four demos' reports are
fixed lists (that may only shrink later).

### F3: VRAM allocation (1 week)

**What changes**

- New module `VramLayout.ts`: a 1024×512 allocation table (in 16-bit units), with no pixel memory.
  - It places framebuffers (one or two display areas), textures and CLUTs.
  - Texture page rules: a page is a 64×256-unit cell (x a multiple of 64, y 0 or 256); a texture
    cannot cross pages; 4bpp has 4 texels per unit, 8bpp 2, 15-bit 1.
  - CLUTs: x a multiple of 16; 16 colours take 16 units, 256 colours take 256 units.
- `PolyTexture` gets an optional `vram?: { x, y, clutX, clutY }`. Textures without it work as
  before.
- `PolyImport` gets a build-time packer: it packs a set of textures and CLUTs into VRAM, throws an
  error when they do not fit (as in real development), and outputs the layout and a usage report.
- F1's `vram` rule gets content: whether this frame's textures plus the framebuffers fit, and
  whether any crosses a page.

**API shape**

```ts
const vram = new VramLayout();
vram.framebuffers(320, 240, { double: true }); // takes (0,0) and (0,240)
const crate = vram.place(crateTexture); // returns the same texture with a vram position
vram.report(); // { used, free, pages: [...], problems: [...] }
vram.picture(); // 1024×512 RGBA showing what each area holds (for debugging)
```

**Defaults unchanged**: the direct path ignores the `vram` field; pixels and hashes do not change.

**Tests** (`poly-vram.test.mjs`): page boundaries, CLUT alignment, the error message when it does
not fit, fixed packing results (the same input gives the same positions), the hash of `picture()`.

### F4: VirtualGpu and PolyConsole (3–4 weeks, with a decision gate)

**What changes**

- A new entry point `@rosie-engine/poly/console` (`exports` in `package.json`, `entries` in
  `clean-source.test.mjs`, `ENTRIES` in `api-report.mjs`).
- `VirtualGpu`: a `Uint16Array(1024 * 512)` VRAM and the GPU registers:
  - draw area (the clip rectangle), draw offset, display area (which part is shown), the current
    texture page and semi-transparency mode, texture window, the dither switch, the mask settings
    (set the mask bit when drawing, check the mask bit before drawing).
  - Commands (ROSIE's own format, not the original bit format): `polygon` (3 or 4 vertices; flat /
    gouraud / textured / textured and shaded; may be semi-transparent), `rect` (a sprite, any size
    or 1×1, 8×8, 16×16), `line` / `polyline`, `fill` (not affected by clipping or the mask, as on
    the hardware), `copy` (VRAM to VRAM), `upload` (write to VRAM), register settings.
- `GpuCommandList`: an array of one frame's commands; the target of
  `PolyRenderer.render(scene, camera, target)` can be a `Framebuffer15` or a `GpuCommandList`. The
  ordering table order is kept as is.
- `PolyConsole implements RasterOutput, SnapshottableOutput`: holds a `VirtualGpu` (and later F6's
  `VirtualSpu`). `render()` turns the display area into RGBA.
- The span loops are shared: textures in VRAM become the current `PolyTexture` shape (a byte or
  halfword per texel) through a "decode cache", which is invalidated when that part of VRAM is
  written. The hot loop does not change. The mask bit uses another set of span functions, chosen
  once per triangle, not tested in the pixel loop.
- Snapshot: VRAM is split into 128 blocks of 64×64, copy-on-write; a snapshot copies only the
  changed blocks and shares the rest. `SnapshotVersion` starts at 1; the registers and the relaxed
  limits (per principle 2 of `PLAN-limits.md`, written only when not the default) are stored with
  it.
- Debug: `vramPicture(gpu)` draws the 1024×512 VRAM as RGBA (4bpp / 8bpp areas show the indices in
  grey).

**API shape**

```ts
import { PolyConsole } from '@rosie-engine/poly/console';
const console = new PolyConsole({ width: 320, height: 240, double: true });
console.gpu.upload(vram.place(crateTexture)); // once when the game starts
// present:
const list = console.begin(); // switches the draw / display area, clears the commands
renderer.render(scene, camera, list);
list.sprite(hud, 8, 8);
list.setClut(waterClut, frame % 8); // CLUT colour cycling
console.end(); // runs the commands, records the meter
```

**Defaults unchanged**: games that do not import `poly/console` are not affected at all, and their
bundles do not grow. `PolyScreen` and the direct path stay as they are.

**Decision gate** (the first week of F4): the span loop with the decode cache is at most 15% slower
than the direct path; a typical frame's snapshot is < 1 ms and < 64 KB. If it fails, stop, and
document F3 plus what the snapshot cannot cover.

**Tests** (`poly-gpu.test.mjs`, `poly-console.test.mjs`):

- Random scenes (random primitives, modes, blending, texture depths) go through both paths and give
  exactly the same pixels.
- The STRICT guarantee (see point 3 of "How tests lock the behaviour").
- The mask bit, `fill` ignoring clipping, `copy` with overlapping areas, display area switching, a
  CLUT write seen as new colours by the next primitive.
- Snapshot round trips; the error message when an old snapshot version cannot be read.
- One demo (Moonlit Gallery is suggested) gets a console build that runs the same tape, with frame
  hashes the same as the direct path.

**File length**: `PolyRenderer.ts` is 345 lines now; once the target is added, "projection and
binning" moves to `PolyEmit.ts`. `VirtualGpu` is split into files by command kind (`GpuDraw.ts`,
`GpuVram.ts`, `GpuSnapshot.ts`), each under 500 lines.

### F5: 2D catch-up (1 week)

The GPU of the time had no tile background hardware; all 2D was drawn with sprites, rects and lines.
So poly's 2D catch-up "helps produce these primitives", and each one counts towards F1's budget.

| Feature                             | Method of the time                                        | Now                         | Added                                                                                 |
| ----------------------------------- | --------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------- |
| Lines                               | flat / gouraud lines, polylines                           | `line`                      | `polyline(fb, points, colors?, semi?)`: a line strip, shared vertices not drawn twice |
| 2D polygons                         | flat / gouraud / textured triangles and quads             | only `triangle` (low level) | `quad2d(fb, corners, mode, tex?, semi?)`, a colour or uv for each corner              |
| Rectangles                          | fill (ignores clipping), flat rect, semi-transparent rect | `fb.rect`, `fb.dim`         | `semi` for `rect`; `fill` ignores clipping as on the hardware                         |
| Tile backgrounds                    | one 8×8 or 16×16 sprite per tile                          | none                        | `TileLayer2d`: tile atlas, map, scrolling; draws only visible tiles, each counts as 1 |
| Sprite size                         | any, or fixed 1×1, 8×8, 16×16                             | any                         | unchanged; over 256 is reported under strict                                          |
| Mixing 2D and 3D                    | 2D primitives go into the ordering table too              | only before or after the 3D | `renderer.ot2d(z, draw)`: inserts 2D drawing into the OT at a depth during render     |
| Screen transitions, split scrolling | VRAM copy                                                 | none                        | only in `PolyConsole` (F4's `copy`)                                                   |

**Defaults unchanged**: these are all new functions; `sprite` and `line` do not change.

**Tests** (`poly-2d.test.mjs`): polyline joints are not drawn twice (visible when semi-transparent);
`quad2d` gives the same pixels as two `triangle`s; `TileLayer2d` edges when scrolled half a tile,
and the number of tiles drawn being only the visible ones; `ot2d` inserts between the right depths;
the hash of one synthetic 2D frame.

### F6: SPU-style sound (2–3 weeks)

**What changes**

A new entry point `@rosie-engine/poly/audio`, in three layers, each usable on its own:

1. **`VirtualSpu` (command model, part of the game state)**
   - 24 voices; each voice has a sample, a pitch (4.12, 4096 = the original sample rate), left and
     right volume, an ADSR state, a reverb switch, key on / key off.
   - Timed in frames, like `VirtualApu` and `VirtualSnesAudio`; when voices run out, stealing
     follows core's `SoundArbiter` rules (priority; at equal priority the oldest is replaced).
   - A 512 KB sound memory budget: samples and the reverb work area both count; going over is listed
     by F1's report (the `soundRam` rule).
   - `snapshot()` / `restore()`, with plain JSON data.
2. **Sample format and tools**
   - ROSIE's own "block ADPCM": blocks of 16 bytes, a 2-byte header (shift, prediction filter
     number, loop flags) and 28 4-bit samples; four integer prediction filters. The same kind as the
     method of the time, but the format and names are ROSIE's.
   - A build-time encoder (`scripts/` or `PolyImport`, kept out of run time like PNG): WAV → block
     ADPCM, choosing the filter with the smallest error for each block. The decoder runs at run
     time, in pure integers.
3. **`SpuMixer` (integer mixer, optional)**
   - 44,100 Hz, exactly 735 samples per frame at 60 fps (882 at 50 fps), so the output length per
     frame is fixed.
   - Per voice: block decoding, pitch stepping (4-point integer interpolation or nearest sample, as
     an option), the ADSR envelope (linear / exponential integer steps), volume.
   - Reverb: an integer reverb of ROSIE's own design (a few comb + allpass stages, with the delay
     lines in the sound memory work area, counted in the 512 KB). It does not copy the hardware's
     reverb program.
   - Outputs an `Int16Array` (interleaved left and right channels).

**Determinism**

- The game state holds only `VirtualSpu`'s command state. The mixer output depends only on the state
  and, like the picture, does not feed back into the game.
- The mixer uses integer arithmetic, so every machine outputs the same; the tests run a hash chain
  over each frame's samples.
- Rewind / restore: the mixer rebuilds from the voice state (sample position, ADSR phase and value,
  reverb delay lines). The reverb delay lines are large, so the mixer's own snapshot lives in
  `PolyConsole`, not in the game state; after a restore the reverb tail may be cleared first, and
  the docs say so (it affects only about one second of reverb).

**How it connects to `AudioSink` / `AudioSync`**

- The compatible path (no core change): `VirtualSpu` also provides an `AudioCommandState` (one piece
  of music + one sound effect + `mutedChannels`), so the existing `AudioSync` → `ChipAudioSink` can
  play it directly, only without the 24-voice mix. It suits games that want only the command model.
- The PCM path (new): the mixer produces 735 samples per frame, and the host plays them from an
  AudioWorklet ring buffer. It needs a new interface
  `PcmSink { push(samples: Int16Array): void; reset(): void }`. poly and web may only import core,
  so this interface goes in core's `Output.ts` (added, with no change to existing types); `web` adds
  `PcmAudioSink`. This is a public API change in core and web: CHANGELOG, `npm run api`. See "Open
  questions".

**Defaults unchanged**: no demo uses sound, so the four demos are not affected; `AudioSync` and
`AudioSink` do not change.

**Tests** (`poly-spu.test.mjs`): the decoded values of each ADPCM filter; the error bound of encoder
→ decoder (a synthetic sine wave); the value at each ADSR phase; sample positions at pitch 4096 /
8192; voice stealing; the 512 KB budget report; a 600-frame mixer hash chain; the same hash after a
snapshot round trip.

### F7: showcase and docs (1 week)

- Pick one demo (Harbor Night is suggested) and add a collapsible "hardware panel", as in Firefly
  Night: primitives and fill per frame, the strict report, the VRAM view, a switch per item (quad
  diagonal, near plane mode, fog mode, dither).
- Add a piece of sound (F6's PCM path) to show the whole path works in the browser.
- Add "simulated / not simulated" to the README's poly table, in the same format as Firefly Night's
  NES table; add comparison pictures to `docs/media/` (`npm run media`).
- Across browsers: open the demo in Firefox and Safari, compare the frame hashes and sound hashes,
  and write the results back to `RESULTS.md`.

### F8 (optional): geometry coprocessor details (3–4 days)

- `RendererOptions.divide: 'exact' | 'table'`: `'table'` approximates the perspective division with
  the publicly documented reciprocal table (results differ by a pixel or two), and saturates the
  division result when the distance is too short.
- Opt-in only, default `'exact'`. There is no real hardware to compare against, so it can only have
  exact value tests written from the docs. The gain is a few pixels, so it comes last; whether to do
  it is decided after F7.

## What every phase does

- Add the new API to `EXPERIMENTAL` in `scripts/api-report.mjs`, run `npm run api`, write a
  CHANGELOG "Unreleased" entry, update the README's poly table; register a new entry point in the
  three places CLAUDE.md lists.
- Tests go in `tests/synthetic/poly-*.test.mjs`, use synthetic data only, and each phase has at
  least one frame (or sound) hash.
- The four demos' `replay.test.mjs` run in every phase, and `expected.json` must not change (unless
  that phase deliberately changes a demo, with the reason in the commit).
- Coverage stays at lines 95%, branches 90%.
- File and function lengths follow CLAUDE.md; hot loops may only be split per row or per span.
- Bench: one Harbor Night frame and a stress scene of 800 textured crates, compared before and after
  each phase.
- When console imports change, check whether a demo's bundle grows from things it does not use.

## What changes

| Area                                          | Change                                                                                                                                                                                   |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/poly/src`                           | New files: `PolyLimits.ts`, `HardwareCheck.ts` (F1), `VramLayout.ts` (F3), `TileLayer2d.ts` (F5), `PolyEmit.ts` (F4 split); changes to raster, Draw2d, renderer, Framebuffer15 (`meter`) |
| `packages/poly/src/console/`                  | `VirtualGpu`, `GpuCommandList`, `GpuDraw`, `GpuVram`, `GpuSnapshot`, `PolyConsole`, `vramPicture` (F4)                                                                                   |
| `packages/poly/src/audio/`                    | `VirtualSpu`, `BlockAdpcm`, `SpuMixer`, `SpuReverb` (F6)                                                                                                                                 |
| `packages/poly/package.json`                  | `./console` and `./audio` added to `exports`                                                                                                                                             |
| `packages/core/src/Output.ts`                 | New `PcmSink` (F6, open)                                                                                                                                                                 |
| `packages/web/src`                            | `PcmAudioSink` (AudioWorklet) (F6)                                                                                                                                                       |
| `scripts/`                                    | VRAM packer (F3), ADPCM encoder (F6), `ENTRIES` and `EXPERIMENTAL` in `api-report.mjs`                                                                                                   |
| `tests/synthetic`                             | `poly-limits`, `poly-vram`, `poly-gpu`, `poly-console`, `poly-2d`, `poly-spu`; `entries` in `clean-source`                                                                               |
| `demos/harbor-night`, `demos/moonlit-gallery` | Hardware panel (F7), console build (F4)                                                                                                                                                  |
| `api/`, README, CHANGELOG, `docs/media`       | Updated in every phase                                                                                                                                                                   |

Not changed: nes, snes, render2d, the four NES / SNES / render2d games and their golden tapes, the
default behaviour of poly's direct path.

## Risks

| Risk                                                      | Impact                                        | Mitigation                                                                                                                                    |
| --------------------------------------------------------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| The meter and the mask slow the hot loop                  | demos drop frames                             | record per primitive / span; the mask uses another set of span functions; bench every phase                                                   |
| The two paths (direct, GPU commands) drift apart          | pixels no longer match, the reference is lost | the random-state equivalence tests must run; there is only one copy of the span loops                                                         |
| VRAM snapshots are too large and slow                     | rewind and rollback slow down                 | 64×64 copy-on-write blocks; built only after F4's decision gate is measured                                                                   |
| No real hardware can prove the budget numbers             | "strict" is questioned                        | the docs say they are orders of magnitude from public specs and can be tuned; the report lists the numbers so people can judge for themselves |
| The PCM sound path lags or crackles in the browser        | a poor experience                             | the ring buffer keeps 2–3 frames; the compatible path (`AudioSync`) always stays                                                              |
| It turns into an emulator                                 | the scope gets out of hand                    | the non-goals are fixed; the command format is ROSIE's own, with no bit compatibility                                                         |
| `PcmSink` changes core                                    | core's API grows                              | only additions, no change to existing types; or keep it in poly first and let web match it by structural typing (open question 2)             |
| The quad diagonal and strict behaviour change the picture | someone thinks it is a bug                    | all opt-in; the docs include before and after pictures                                                                                        |

## Open questions

1. **Naming the limits**: `limits` (as in `PLAN-limits.md`), `profile` or `hardware`? Suggested:
   `limits`, one set for all three consoles, with `check` / `enforce` meaning the same as render2d's
   `RuleMode`.
2. **Where `PcmSink` goes**: (a) core's `Output.ts` (clean, but changes core's API); (b) defined in
   poly, with web not importing it and matching it by structural typing. Suggested: (a), because
   SNES sampled sound may need it later too.
3. **Should the violation report type move to core**: render2d's `StyleViolation` and poly's
   `PolyViolation` have the same shape. Moving it to core would let the overlay be shared, but core
   gains a type. Suggested: wait until the NES / SNES hardware check (`PLAN-limits.md`) is done too,
   then move them together.
4. **Which path new games use by default once VirtualGpu is done**: suggested: keep the direct path
   as the default (simple, fast); only games that need VRAM behaviour use `PolyConsole`.
5. **The `quadSplit` default**: keep `'fan'` (leaving the demos alone), or change it to `'hardware'`
   in the next major version and re-record the four demos? Suggested: keep it; only the strict
   preset turns it on.
6. **The strict preset's budget values**: how many triangle equivalents and how much fill per frame
   (one set each for 30 fps and 60 fps?). To be decided after F1 has measured the four demos.
7. **The mixer's sample rate**: 44,100 Hz (735 samples per frame, as on the hardware), or 22,050 Hz
   to halve the work? Suggested: 44,100, adding an option if performance falls short.
