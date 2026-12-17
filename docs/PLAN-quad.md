# Plan: `quad`, a 32-bit virtual console built on quads and background planes

Status (2026-12-16):

- Q0 done: the unconfirmed specifications were checked against the manuals; see "Hardware
  specification". The manuals do not describe how a distorted quad is stepped, so we use a rule of
  our own.
- Q1 done, **both gates passed** (branch `quad/q1-raster`): `SpriteBuffer`, `quad`. 1,000 quads
  take 2.0 ms (gate 5 ms); the comparison image `docs/media/quad-compare.png` shows the difference
  at a glance.
- Q3 done (branch `quad/q3-planes`): `PlaneUnit` and the scroll, rotation, window and blend
  modules; demo image `docs/media/quad-planes.png`. 4 scroll planes plus 1 rotation plane take
  2.3 ms (target 3 ms). What is not done yet is listed under "Q3".
- Q2 done: `QuadProcessor`, `QuadVram`, colour-table textures, the full colour calculation, lines
  and outlines; `PlaneUnit` supports priority and blending per sprite. Where it differs from the
  plan is listed under "Q2".
- Q4 done: `poly` splits out `PolyProjector`; `quad` has `QuadRenderer`, `QuadMesh`, `QuadSprite`,
  `bakeTextures` and `floorPlane`. Demo image `docs/media/quad-scene.png`. Where it differs from the
  plan is listed under "Q4".
- Q5 done: `QuadConsole`, snapshots (`ArrayBook`, `PlaneState`) and the limit check
  `quadViolations`. A typical snapshot takes 0.25 ms and adds 14 KB (target 1 ms, 64 KB). Where it
  differs from the plan is listed under "Q5".
- Q6 done: the demo Saffron Run (`demos/saffron-run`); open question 3 chose a new small demo. The
  bot runs 2,520 frames, the picture hash is the same in Node, Chromium, Firefox and WebKit, and no
  frame breaks a hardware limit.
- Q7 done (branch `quad/q7-sound`): the sound unit `@rosie-engine/quad/audio`; Saffron Run has
  music and sound effects. With all 32 slots busy, mixing one frame takes about 1–2 ms.
- The name is `quad` (open question 1).

## Background

The GPU, VRAM and sound unit of `poly` follow the PS1's rules: triangles, UVs, one shared VRAM, no
background hardware. The Sega Saturn is from the same era but works differently:

- one chip (VDP1) stretches a whole texture to four corners and draws it into its own framebuffer;
- another chip (VDP2) composes several layers of scrolling and rotating background planes per
  pixel in real time, then stacks them with VDP1's picture by priority.

So it cannot be a set of options on `poly`: putting two sets of VRAM rules and limit checks in one
package would make both sides harder to read. This plan opens a separate package.

## Goals and non-goals

**Goals**

- Reproduce the **rules and limits** of this kind of console: forward-mapped textured quads,
  additive gouraud, mesh, background planes, a rotating floor, priority and colour calculation.
- Keep ROSIE's promises: integer arithmetic, the same pixels on every machine, tape replay,
  snapshots, golden tests.
- Leave everything that exists unchanged: the picture hashes of `poly` and its demo, the golden
  tapes of the four games.

**Non-goals**

- Emulating the CPU, BIOS, disc, bus or cycle-exact timing; reading or writing any original format.
- A WebGL backend. Software drawing only at first, like `poly`.
- Hi-res (640 / 704 wide) and interlace. To be discussed later if needed.
- The sound unit's DSP programs (see "Q7").

## Naming

`PLAN-poly-3d.md` and `PLAN-poly-fidelity.md` already set the rule: public names use no vendor
trademarks. So the package is not called `saturn`; its working name is `@rosie-engine/quad`. The
chips get neutral names too:

| Hardware name in this document | Name in code    | Contents                                                 |
| ------------------------------ | --------------- | -------------------------------------------------------- |
| VDP1                           | `QuadProcessor` | command list, texture memory, two framebuffers           |
| VDP2                           | `PlaneUnit`     | background planes, windows, priority, colour calculation |
| Sound unit                     | `QuadSound`     | 32 slots, sound memory, songs                            |
| Whole console                  | `QuadConsole`   | both plus snapshots; the output for the host             |

README and CHANGELOG always say "32-bit era".

## Hardware specification: how much is confirmed

"The manual" is the online version of Sega's VDP1 / VDP2 User's Manual (see "References").

| Item                                          | Contents                                                                                                                                                                                                                                                                                                                                                                                               | Source           |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------- |
| VDP1 memory                                   | 512 KB VRAM holding commands, textures, colour tables and gouraud tables; two framebuffers of 256 KB each                                                                                                                                                                                                                                                                                              | Manual           |
| Texture size                                  | width a multiple of 8, 8–504; height 1–255                                                                                                                                                                                                                                                                                                                                                             | Manual           |
| Quads                                         | four vertices A–D; coinciding vertices make a triangle                                                                                                                                                                                                                                                                                                                                                 | Manual           |
| gouraud                                       | one 5-bit RGB per vertex, **added** (value − `10H`) then clamped to `00H`–`1FH`; only guaranteed for RGB textures                                                                                                                                                                                                                                                                                      | Manual           |
| VDP1 colour calculation                       | replace, shadow, half-luminance, half-transparency, gouraud, and gouraud with half-luminance or half-transparency; half-transparency only blends when the MSB of the pixel underneath is 1, otherwise it replaces                                                                                                                                                                                      | Manual           |
| mesh                                          | draws only the pixels where x + y is even                                                                                                                                                                                                                                                                                                                                                              | Manual           |
| Cost of transparency                          | shadow and half-transparency are about 6 times slower                                                                                                                                                                                                                                                                                                                                                  | Manual           |
| Background planes                             | NBG0–3 and RBG0, RBG1; one rotation plane can coexist with normal planes, with two rotation planes there are no normal planes                                                                                                                                                                                                                                                                          | Manual           |
| Plane features                                | line scroll and vertical cell scroll only on NBG0, NBG1; NBG2, NBG3 only 16 / 256 colours and no scaling                                                                                                                                                                                                                                                                                               | Manual           |
| VDP2 memory                                   | 512 KB VRAM, 4 KB colour RAM (1,024 or 2,048 colours, or 1,024 24-bit colours)                                                                                                                                                                                                                                                                                                                         | Manual           |
| Priority                                      | 3 bits per plane, 0 means not shown; a sprite picks one of 8 registers                                                                                                                                                                                                                                                                                                                                 | Manual           |
| Windows                                       | W0, W1 (rectangle or per line) and the sprite window; inside or outside, AND / OR                                                                                                                                                                                                                                                                                                                      | Manual           |
| Rotation                                      | two parameter sets A, B; the coefficient table is read once per line or per dot and can replace kx, ky or Xp; the matrix has 12 integer bits plus 10 fraction bits                                                                                                                                                                                                                                     | Manual           |
| Screen size                                   | width 320 / 352, height 224 / 240 / 256                                                                                                                                                                                                                                                                                                                                                                | Manual           |
| Colour calculation ratio                      | 5 bits, 32 steps from 31:1 to 0:32; or plain addition, clamped at `FFH`                                                                                                                                                                                                                                                                                                                                | Manual           |
| Repeated pixels that fill gaps                | distorted quads draw some pixels twice to fill gaps, which breaks half-transparency                                                                                                                                                                                                                                                                                                                    | Secondary source |
| Stepping when a texture is drawn line by line | how the edges and the lines are each rounded, and on which side the gap-filling pixel goes: none of the relevant chapters say                                                                                                                                                                                                                                                                          | Unconfirmed      |
| VRAM access cycles                            | 8 accesses per cycle, across 4 banks; at 1x scale a 16-colour plane needs 1 pattern access plus 1 character access, 256 colours 2 character accesses, 2,048 and 32,768 colours 4; shrinking to 1/2 doubles them all, to 1/4 multiplies them by 4; the vertical cell scroll table needs 1. A rotation plane's map and characters each take a bank of their own; the per-line coefficient table does not | Manual           |
| sprite type                                   | 16 types, which divide 16 or 8 bits among shadow, priority, ratio and colour; RGB pixels always use priority and ratio register 0                                                                                                                                                                                                                                                                      | Manual           |
| Order at equal priority                       | sprite, RBG0, NBG0, NBG1, NBG2, NBG3, front to back                                                                                                                                                                                                                                                                                                                                                    | Manual           |

For the "Unconfirmed" items we set a rule of our own, write it in a code comment and lock it with
tests; the documentation does not claim it matches the hardware. The mosaic page could not be read;
check it when Q3 gets there.

`quad`'s stepping rule: the two edges A–D and B–C advance in the same number of steps, the major
axis of the longer edge; each step draws one line of texels. When a step moves diagonally, one
extra pixel is drawn, always on the same side of the direction of travel. With "always step the
major axis first" instead, the extra pixel switches sides when the slope crosses 45° and leaves
holes; the first version did that, and the random tests caught it.

## Performance

Measured on the prototype on an Apple M1 Pro, Node 20, 320×224, median. The code is simplified,
not optimised, and leaves out the 3D geometry.

| Work                                                                      | Per frame |
| ------------------------------------------------------------------------- | --------- |
| 1,000 quads of about 24×24, as two `poly` triangles                       | 3.3 ms    |
| The same quads, forward-mapped                                            | 6.9 ms    |
| As above, all half-transparent                                            | 7.8 ms    |
| 4 scroll planes plus a sprite layer, priority compared per pixel, to RGBA | 2.0 ms    |
| Plus 1 rotation plane                                                     | 2.3 ms    |

- Forward mapping costs about 2.1 times as much as triangles. Writes are 1.18 times the pixels
  covered, and 18% of the pixels are drawn twice or more; this is where the half-transparency
  artefacts come from.
- These are the prototype's figures. The real Q1 code (`bench/quad.mjs`, same machine) is much
  faster:

| 1,000 quads                               | Per frame |
| ----------------------------------------- | --------- |
| Replace                                   | 2.0 ms    |
| 16-colour colour-table texture            | 3.6 ms    |
| Half-transparent                          | 2.5 ms    |
| mesh                                      | 6.0 ms    |
| gouraud                                   | 6.2 ms    |
| `poly`, textured                          | 3.3 ms    |
| `poly`, textured with lighting and dither | 11.6 ms   |

- Lit 3D uses gouraud; with the planes it comes to about 8 ms, which fits in 16.7 ms on a desktop.
  A phone 6 times slower needs about 50 ms and does not fit, so **phones are not a target**.
- The real Q3 code (`bench/quad-planes.mjs`, 320×224, sprite layer included, same machine): 4
  scroll planes 1.8 ms; 4 scroll plus 1 rotation 2.5 ms; the same planes all blended 4.5 ms; 2
  rotation planes 1.8 ms (with Q2's sprite layering). The test images are noise with scattered
  transparent pixels, close to the worst case.
- mesh and clipped quads take the general path with a per-pixel check. If they become a
  bottleneck later, they get loops of their own.

## Architecture

### Layers

```text
core → render2d → nes / snes
core → poly → quad
```

`quad` may import `core` and `poly`; `poly` does not know `quad`. The approaches considered:

| Approach                                | Pros                                | Cons                                                           |
| --------------------------------------- | ----------------------------------- | -------------------------------------------------------------- |
| **`quad` imports `poly` (recommended)** | no copied geometry; smallest change | the first console package to depend on another console package |
| Move the geometry into `core`           | cleanest layering                   | `core` grows, and every public import path of `poly` changes   |
| Copy it                                 | fully independent                   | about 800 lines kept in two copies, which soon drift apart     |

### What is shared with `poly`

| Part of `poly`                                                            | Usable?                                                                                              |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `PolyMath`, `Geometry`, `Object3D`, `Scene`, `Animation`, `OrderingTable` | used as is                                                                                           |
| `PolyLighting`                                                            | used as is: its neutral value 128 shifted right by 3 is exactly 16, that is `10H`                    |
| `PolyRenderer`                                                            | must be split first: projection, culling, lighting and "cutting into triangles" are in one class now |
| `PolyRaster`, `PolySpans`, `VramLayout`, `PolyLimits`, `console`          | not used; the rules differ                                                                           |

`PolyRenderer` splits in two: `PolyProjector` walks the scene and produces projected faces;
`PolyRenderer` cuts the faces into triangles and draws them. `quad` uses the same `PolyProjector`
and draws the faces as quads. The split must not change any `poly` picture hash.

### What having no UVs means

This is the biggest difference from `poly`, and it affects the art workflow too:

- Each face uses **one whole** texture; it cannot take a piece of an atlas. The UVs of existing
  models must be cut at build time into one small texture per face, with the width padded to a
  multiple of 8.
- A texture cannot repeat within a face; a large floor needs a rotation plane, or many faces.
- A triangle is a quad with two coinciding vertices; the texture shrinks to a point at that corner.
- The near plane only supports `'drop'`. The shapes that `'clip'` cuts out no longer match a whole
  texture; `'subdivide'` would need textures cut into quarters in advance, and is left out for now.

### Data flow

```text
present:
  quad.begin()
  planes.scroll(0, ...), planes.rotation(...)      ← background
  renderer.render(scene, camera, quad.sprites)     ← 3D, turned into quad commands
  quad.sprites.sprite(...)                         ← 2D
  quad.end()
render(): composes the sprite framebuffer and each plane line by line → RGBA
```

3D is always drawn into the sprite framebuffer first, and then takes part in the priority
comparison as one whole layer. A plane never goes between two 3D faces unless those faces have
different priorities; this is a hardware limit, not a bug.

## Phases

Size is a rough estimate in new source lines, tests excluded.

| Phase | Contents                                              | Size              | Depends on           |
| ----- | ----------------------------------------------------- | ----------------- | -------------------- |
| Q0    | Fill in the unconfirmed specification                 | docs only         | —                    |
| Q1    | Forward-mapped quads, **decision gate**               | about 300 lines   | Q0                   |
| Q2    | `QuadProcessor`: commands, memory, colour calculation | about 700 lines   | Q1                   |
| Q3    | `PlaneUnit`: scroll, rotation, windows, composition   | about 1,000 lines | Q1 passed            |
| Q4    | 3D: split out `PolyProjector`, `QuadRenderer`         | about 400 lines   | Q2                   |
| Q5    | `QuadConsole`: snapshots, limit checks                | about 600 lines   | Q2, Q3               |
| Q6    | demo, README, media                                   | about 800 lines   | Q4, Q5               |
| Q7    | (optional) sound unit                                 | about 1,000 lines | a game that needs it |

Q2 and Q3 can be done in parallel.

### Q0: fill in the specification

Read the chapters of the manual not yet read: VRAM access cycles, coefficient tables, sprite types,
windows, colour calculation ratios, mosaic, colour offset, shadow. Update the table above with
sourced values, and list the items that could not be filled in and the rules we chose.

### Q1: forward-mapped quads (decision gate)

- Open `packages/quad` on its own branch (merged only if it passes), with the first module
  `QuadRaster.ts`:
  - advance along the two edges A–D and B–C together, drawing one line of texels per step;
  - add one pixel on diagonal steps, so it leaves no holes and writes some pixels twice;
  - do replace, half-transparency, mesh and additive gouraud first.
- A comparison image: the same distorted checkerboard, as two `poly` triangles and forward-mapped,
  side by side.

**Gate**, both must pass to go on:

1. The same scene of 1,000 quads takes no more than 5 ms after optimisation (prototype 6.9 ms).
2. The difference in the comparison image is visible at a glance. If it is not, there is no reason
   for another package.

If it fails, stop, and add mesh and a rotating floor to `poly` instead.

**Tests** (`quad-raster.test.mjs`): an axis-aligned quad equals the source image; random convex
quads have no holes; coinciding vertices; the exact values of twice-written pixels under
half-transparency; gouraud values at `00H`, `10H`, `1FH`; picture hashes of random scenes.

### Q2: `QuadProcessor`

- `QuadVram`: allocation of the 512 KB. Texture widths are multiples of 8; commands, colour tables
  and gouraud tables take space too; if it does not fit, it throws.
- Commands: normal / scaled / distorted sprites, flat-colour quads, polylines, lines, user
  clipping, the coordinate origin. The format is ROSIE's own objects, with no bit compatibility and
  no jump / call.
- Texture depths of 16, 64, 128 and 256 colours and RGB; texel 0 is transparent.
- The full colour calculation table. gouraud on colour-table textures is reported, since the
  hardware does not guarantee the result.
- Two framebuffers and swapping. A framebuffer can hold RGB, or a colour RAM index plus priority.

Where it differs from the above:

- A command draws into the back framebuffer when it is called, with no separate list: nothing can
  see the picture before `end()`, so a list would make no visible difference. There is still a
  limit on commands per frame (1,024 by default, each taking 40 bytes of memory); going over it
  throws.
- `QuadVram` only allocates and checks; it stores no texels. Textures are read from the game's
  arrays. Colour-table textures become pixel values only as each line is drawn, so colour-table
  animation has no stale cache.
- Colour-table pixels in the framebuffer use one fixed layout: 11 bits of colour, 2 bits of blend
  select, 2 bits of priority select. The hardware has 16 sprite types to choose from; this one
  keeps all 2,048 colours and can be mixed with RGB pixels.
- RGB pixels always use priority and blend 0, as on the hardware. To put a sprite in front of a
  half-transparent plane with another sprite behind it, one of them must use colour-table pixels.
- The blend select can be `null` (no blending). The hardware decides whether to blend by a
  priority condition; this is a simplification.
- Not done: end codes, high-speed shrink (HSS), MSB set (used by the VDP2 shadow and the sprite
  window).
- gouraud on colour-table pixels draws the pixels unchanged. The hardware does not guarantee the
  result, so the report goes into Q5's `QuadLimits`.

**Tests** (`quad-processor.test.mjs`): hand-computed values for each colour calculation, inside and
outside the clipping, allocation errors, command order.

### Q3: `PlaneUnit`

- `PlaneScroll`: four scroll planes, characters of 8×8 cells and 2×2 cells, integer scrolling;
  scaling, line scroll and vertical cell scroll on NBG0, NBG1.
- `PlaneRotation`: one or two rotation planes, parameters A / B, per-line coefficient tables. Comes
  with a `perspectivePlane(...)` that computes the parameters of a floor, for the same use as the
  SNES's `mode7Perspective`. Per-dot coefficient tables are left for later.
- `PlaneWindow`: W0, W1 (rectangle or per line) and AND / OR. The sprite window waits until Q0 has
  confirmed the sprite types.
- `PlaneCompose`: compares priority per line, then does the colour calculation (ratio or addition),
  colour offset, line colour and back screen.
- Combinations the hardware does not allow (for example two rotation planes plus a scroll plane)
  throw, since the hardware has no picture for them.

Hot loops are split per line, not per pixel. Planes that are off cost no time.

Where it differs from the above:

- Composition is in `PlaneUnit` and `PlaneMix`; there is no `PlaneCompose`. A plane has one
  priority for the whole frame, so the planes are sorted once per frame and stacked back to front
  on each line, with no per-pixel priority comparison.
- Per-sprite priority comes from Q2's colour-table pixels; see "Q2".
- Coordinates are all integers. Rotation plane positions are in 1/1024 pixel; scroll plane
  scrolling is in whole pixels.

Not done yet, to be added when needed: RGB texture cells, 24-bit colour RAM, per-dot coefficient
tables, switching parameters A / B by window or by coefficient, the sprite window, priority and
blending per character or per dot, three-layer blending, shadow, mosaic. The VRAM access cycle
limits go into Q5's `QuadLimits`.

**Tests** (`quad-planes.test.mjs`): scroll wrap-around for each kind of plane; a rotation plane at
0 degrees and scale 1 equals a scroll plane; priority 0 is not shown; the order at equal priority;
window logic; per-line effects; the performance scene (4 scroll planes plus 1 rotation plane)
within 3 ms.

### Q4: 3D

1. First split `PolyProjector` out of `poly`, in a commit of its own, with every `poly` test and
   demo hash unchanged.
2. `QuadRenderer`: one quad command per face, into the `OrderingTable` by mean depth.
3. Lighting becomes gouraud: `(c >> 3) - 16`.
4. Fog: additive gouraud can push a face towards black or white, but cannot mix it into an
   arbitrary colour. Darkening is supported first; other colours use the planes' colour
   calculation.
5. `scripts/quad-textures.mjs`: at build time, turns models with UVs into one texture per face and
   reports how much VRAM they use.

Where it differs from the above:

- `PolyProjector` is an abstract base class shared by `PolyRenderer` and `QuadRenderer`, so the
  public API of `PolyRenderer` does not change. Before and after the split, 1,500 random scenes
  were compared, with identical pixels and counts.
- The `(c >> 3) - 16` of point 3 is simply `quad`'s gouraud value `c >> 3` (16 is neutral). A
  flat-colour face uses grey 16 plus gouraud, and the result is exactly the colour `poly` computes.
- Fog can only darken, and by at most 16: a bright texel is still visible in the thickest fog.
  `mode: 'mix'` throws. Flat-colour faces do not have this limit and can mix into the fog colour.
- Textures that refer to colour RAM (bank) get no lighting and no fog, since the hardware does not
  guarantee the result of gouraud on colour-table pixels.
- Added `floorPlane(camera, ...)`: from a rotation plane's matrix and per-line coefficient table, it
  computes a floor seen through the same camera as the 3D, with a downward tilt too.
- Added `QuadSprite` (a texture that always faces the camera) and `drawAt` (puts 2D commands into
  the depth order), for the same uses as `poly`'s `Billboard` and `drawAt`.
- Faces with a corner beyond 2,048 pixels are not drawn: drawing such a large quad line by line is
  too slow. The rasteriser also skips the parts where whole lines are off screen, and uses a fast
  loop for the parts where whole lines are on screen.
- The texture-cutting logic is in the package (`bakeTextures`); `scripts/quad-textures.mjs` only
  reads OBJ and PNG and writes the module.

Performance (`bench/quad-scene.mjs`, M1 Pro): 12 spheres with 1,920 faces in all, 837 lit textured
faces drawn: `quad` 2.9 ms, `poly` 2.3 ms.

**Tests** (`quad-renderer.test.mjs`): sorting, culling, the values of the lighting conversion, the
hash of a synthetic scene.

### Q5: `QuadConsole` and limit checks

- `QuadConsole implements RasterOutput, SnapshottableOutput`.
- Snapshots: both VRAMs, colour RAM, registers. VRAM uses copy-on-write blocks, as `poly`'s
  `GpuVram` does; finished framebuffers are not stored by default. Target: under 1 ms and 64 KB
  for a typical frame.
- `QuadLimits`: the reports have the same shape as `PolyViolation`. The rules: commands per frame,
  weighted fill (half-transparency counts 6 times), texture size, VRAM, gouraud on colour-table
  textures, plane combinations. Report only by default.
- The per-frame budgets are of the order of the public specifications, not measured; the docs must
  say so.

Where it differs from the above:

- Textures, colour tables, maps and cells are the game's own arrays, not in one real VRAM, so
  `GpuVram`'s dirty flags are not used. `ArrayBook` compares the contents at each snapshot and
  shares the 1 KB blocks that did not change; a game that changes its arrays directly (palette
  animation, map changes) need not tell it.
- The harness copies snapshots when it restores them, and saving turns them into JSON, so arrays
  cannot be identified by object reference. An array is named by "its contents when first seen",
  so the same game gets the same names in a new session. Restoring writes the contents back into
  the original arrays, so an array that gets rewritten can belong to only one console.
- Arrays should be created once and reused. An array rebuilt each frame gets a new name each frame.
- The sprite picture is not stored by default; after a restore it is empty until the next frame is
  drawn. To show it at once, turn on `keepPictures`.
- A snapshot between `begin()` and `end()` is not allowed and throws.
- The limit check is a function that only reads the finished frame; it needs no meter attached
  first as `HardwareCheck` does. The fill count is of the pixels walked, including transparent,
  repeated and partly clipped lines.
- Texture size, sprite memory and the command limit already throw when broken, so they have no
  rules.
- Added rules found in the manual: vertex coordinates −1024 to 1023, plane memory, plane access
  counts, shrink limits, rotation planes cannot share data. The access count check only catches
  "not enough however it is laid out"; passing does not mean any layout works.
- `QuadRenderer` allows vertices up to 2,048, wider than the hardware; beyond the hardware range,
  the `coordinates` rule reports it.

Performance (`bench/quad-snapshot.mjs`, M1 Pro):

| Case                            | First           | Each after     | Restore |
| ------------------------------- | --------------- | -------------- | ------- |
| Typical (64 textures, 2 planes) | 7 ms, 430 KB    | 0.25 ms, 14 KB | 1.4 ms  |
| Both memories full              | 13 ms, 1,883 KB | 0.95 ms, 39 KB | 6.3 ms  |

**Tests** (`quad-console.test.mjs`): the picture hash after a snapshot round trip; for each rule,
one scene exactly at the limit and one over it.

### Q6: demo and docs

A small demo that shows, with as little content as possible, what `poly` cannot do: an endless
floor from a rotation plane, a sky of several scrolling layers, quad characters, mesh shadows, and
the repeated pixels of half-transparent quads. It comes with a collapsible panel that turns the
planes on and off layer by layer and shows the limit report.

- Rules, bot, tape and `expected.json` as in the other demos.
- The README gains a description of the package and an "emulated / not emulated" table;
  `docs/media/` gains Q1's comparison image.
- The picture hash is the same in Node, Chromium, Firefox and WebKit.

What it became:

- Drive a sand skiff twice round a desert trade route before sunset, passing arches in order to
  gain time and a tailwind. The desert is a world 4,096 units square whose edges join up, and the
  whole of it (trade route included) is the map of one rotation plane.
- The three kinds of transparency each have a use: the sail is a half-transparent quad that blends
  only with other quads; shadows and dust are mesh; dust devils use colour codes and blend with the
  planes.
- The HUD is scroll plane 3, whose map is rewritten directly each frame; the heat haze on the
  horizon is line scroll; the sky darkens with colour offset.
- The panel can switch each layer on and off, and switch how the sail is drawn; it only changes
  the picture and does not go into the tape.
- The browser checks hook into `tests/browsers` and run with the games' golden tapes.
- Performance (before sound): about 59 fps in Chromium, about 5.5 ms a frame in Node.

### Q7 (optional): sound unit

32 slots, each of which can hold PCM or act as an FM operator, and 512 KB of sound memory. It
lives in a separate entry point, `@rosie-engine/quad/audio`, so games that use no sound do not
bundle it.

| Item        | Approach                                                                                                                                  | Source          |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| Sampling    | 8 / 16-bit, 44.1 kHz, two-point linear interpolation; three kinds of loop: normal, reverse, alternate                                     | Manual          |
| Pitch       | octave plus a 10-bit fraction (`slotStep` checked against the manual's note table); multipliers in a patch are finer than the hardware's  | Manual, our own |
| FM          | the average of two inputs; depth 5–15, moving 2^depth samples at full scale; self-modulation uses the average of the previous two samples | Manual, our own |
| Envelope    | attack, decay, decay level (3 dB a step), fade, release, computed in dB; times are given directly                                         | Our own         |
| Volume, pan | total level 0.375 dB a step, send level 6 dB a step, pan 3 dB a step                                                                      | Manual          |
| LFO         | 32 speeds, 8 depth levels; triangle wave only                                                                                             | Manual          |
| Reverb      | reuses `SpuReverb` from `poly/audio`, which takes sound memory; DSP programs are not emulated                                             | Our own         |

- The manual's envelope rate table is only a graph, with no numbers to be found, so envelopes do
  not use the hardware's rate values.
- The state is plain data, and the sound is computed straight from "how long since the key-on", so
  snapshots, rewind and replay need not store the mixer. The exceptions are the previous two
  samples of feedback FM and the reverb's delay lines: after a rewind they start empty.
- When slots run out, the lowest-priority, oldest note gives way first; if there is still no room,
  the note is not played.
- `SoundPcmSource` keeps the state frame by frame and mixes a few frames late, so notes are not
  affected by the browser's playback blocks, and each lands in its own frame.
- The song format is `SpuSong` from `poly/audio`; songs read by `readSeq` play too.
- Tests (`quad-audio.test.mjs`): FM against the formula, vibrato against point-by-point
  accumulation, loops, envelopes, priority, songs, snapshots, streaming identical sample by
  sample, and a hash of the whole sound.

## In every phase

- Register the new package: workspaces in the root `package.json`, `tsconfig.json`,
  `eslint.config.mjs`, `allowed` and `entries` in `clean-source.test.mjs`, `ENTRIES` in
  `api-report.mjs`.
- Add new modules to `EXPERIMENTAL`, run `npm run api`, write a CHANGELOG "Unreleased" entry.
- Tests use synthetic data only. Run `npm run check` once before a commit.
- The limits of 100 lines per function and 800 lines per file are not relaxed.
- Games that do not import `quad` keep the same bundle size.

## Risks

| Risk                                         | Impact                          | Mitigation                                                   |
| -------------------------------------------- | ------------------------------- | ------------------------------------------------------------ |
| Forward mapping is too slow                  | the demo drops frames           | the Q1 gate; axis-aligned sprites take a fast path           |
| Stepping details differ from the hardware    | "is it faithful?" is questioned | marked unconfirmed; tests lock our own rule                  |
| Splitting `PolyRenderer` changes the picture | `poly` demo hashes change       | a separate commit that only moves code; run every hash first |
| No UVs makes models hard to build            | the demo cannot be made         | Q4's conversion tool; the demo uses simple box models        |
| The scope grows into an emulator             | never finished                  | non-goals fixed; the command format is ROSIE's own           |
| Too many packages, the project loses focus   | hard to maintain                | no package unless Q1 passes                                  |

## Open questions

1. **Name**: decided, `quad`.
2. **Layers**: decided, `quad` depends on `poly`; see "Layers" for why.
3. **Form of the demo**: a new small demo, or a fourth kind of picture in Era Rift? A new small
   demo is recommended. Era Rift's content was not designed for rotation planes.
4. **Sound unit**: done; see "Q7".

Item 3 is decided: a new small demo (Saffron Run).

## References

- [VDP1 User's Manual](https://www.infochunk.com/saturn/segahtml_en/hard/vdp1/index.htm)
- [VDP2 User's Manual](https://www.infochunk.com/saturn/segahtml_en/hard/vdp2/index.htm)
- [Overview Manual: VDP2](https://www.infochunk.com/saturn/segahtml_en/hard/intr/hon/p03_40.htm)
  (colour calculation ratios)
- [Sega Saturn Architecture, Rodrigo Copetti](https://classic.copetti.org/writings/consoles/sega-saturn/)
  (secondary source: gap-filling pixels, half-transparency artefacts)
- [Yamaha YMF292](https://en.wikipedia.org/wiki/Yamaha_YMF292) (secondary source: sound unit)
