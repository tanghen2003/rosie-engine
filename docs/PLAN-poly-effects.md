# Plan: complete poly's 32-bit style 3D and 2D effects

Status (2026-12-13): P1–P7 done (branch `poly-engine`). The open questions were settled as
recommended: model and texture conversion lives in `PolyImport` (it takes RGBA only; PNG decoding
is left to the caller), fog `mix` is done, `scene.light` became `scene.lights` outright, and
VirtualGpu is not built.

## Background

`@rosie-engine/poly` (experimental) already has the core shape of 32-bit style 3D:

- 4.12 integer geometry, with vertices snapped to whole pixels;
- affine textures, 16-colour CLUT, 4×4 dithering, a 15-bit picture;
- an ordering table (no Z-buffer);
- two kinds of flat-colour semi-transparency;
- one lighting value per face, plus fog;
- three.js-style `Scene`, `Mesh`, `Camera`, `PolyRenderer`.

Compared with the common PS1 effects, about 70% of the 3D side is done, about 10–20% of the 2D
side, and sound has not started. This plan fills the gaps, starting with what games use most and
what does not touch the architecture.

## Goals and non-goals

Goals:

- Add the common picture effects: textured semi-transparency, 2D sprites and lines, per-vertex
  lighting, 256-colour and 15-bit textures, near-plane handling, clip regions, keyframe animation,
  render to texture.
- Each one keeps ROSIE's guarantees: integer arithmetic, the same pixels on every machine, and
  testable in Node with picture hashes.
- Harbor Night's M3 (lighting, fog, HUD) is built directly on these features.

Non-goals:

- Emulating PS1 hardware. What is built here is "32-bit style": there is no real hardware to
  compare pixel by pixel, so the tests lock poly's own results.
- FMV (MDEC), CD-XA streaming.
- A full VirtualGpu (1 MB VRAM, GPU commands, VRAM snapshot). This is Phase 1 of
  `PLAN-poly-3d.md`; whether to build it is decided at the end of P7.
- SPU sound. This is Phase 5 of `PLAN-poly-3d.md`, scheduled separately.

## Phases

| Phase | Content                                                                                                     | Estimate | Depends on |
| ----- | ----------------------------------------------------------------------------------------------------------- | -------- | ---------- |
| P1    | Complete semi-transparency: four blend modes, textured semi-transparency, a per-texel semi-transparency bit | 2 days   | —          |
| P2    | 2D: sprites, lines, billboards; an example combined with render2d                                           | 2–3 days | P1         |
| P3    | Lighting: vertex normals, per-vertex lighting, up to 3 directional lights, a fog gradient option            | 3 days   | —          |
| P4    | Textures: 256-colour and 15-bit textures, texture window (repeat inside an atlas)                           | 2 days   | —          |
| P5    | Near-plane subdivision or clipping, drawing area (viewport) clipping                                        | 2 days   | —          |
| P6    | Keyframe animation, a model import tool                                                                     | 1 week   | —          |
| P7    | Render to texture (light version)                                                                           | 3–4 days | P4         |

P1–P5 together take about 2.5 weeks, after which the common 3D and 2D effects are broadly
complete. With P6 and P7, about 4.5 weeks. P3, P4 and P5 do not depend on each other and can be
reordered.

### P1: complete semi-transparency (2 days)

- `Material.blending` grows to four modes, named after the blend formula:
  - `'blend'`: B/2 + F/2 (exists)
  - `'add'`: B + F (exists)
  - `'subtract'`: B − F
  - `'quarter'`: B + F/4
- Textured semi-transparency: when `map` is combined with `blending`, the texture is blended on
  with the blend mode, and its brightness is also adjusted by the vertex colour. Today `blending`
  works with flat colour only.
- A per-texel semi-transparency bit: `polyTexture(w, h, texels, colors, { semi: [3, 4] })` names
  which colour indices are semi-transparent, stored in bit 15 of the CLUT entry. On a mesh with
  `blending` on, only those texels blend; the others stay opaque as usual. Used for framed glass
  and smoke with semi-transparent edges.
- raster: add span functions for subtract and quarter, and a "texture + blend" span function.
  `PolyRaster.ts` would pass 500 lines, so the span functions move to `PolySpans.ts`, and
  `PolyRaster.ts` keeps only edge stepping and dispatch.
- Tests: the pixels of each blend mode computed to exact values; STP texels blend, other texels
  do not; index 0 stays transparent.
- Harbor Night: the water surface becomes textured semi-transparency; the searchlight gets a
  `quarter` beam of light.

### P2: 2D (2–3 days)

- 2D functions that draw straight into the picture, called after `renderer.render`:
  - `sprite(fb, tex, x, y, { u, v, w, h, flipX, flipY, color, blending })`: a textured rectangle,
    unscaled, like the PS1's sprites.
  - `line(fb, x0, y0, x1, y1, colorA, colorB?, { blending })`: a flat or gouraud line, with
    dithering.
  - `fb.rect` exists.
- `Billboard` in the scene: a textured quad that always faces the camera, sized in world units,
  entering the ordering table by depth. Used for trees, sparks, rain, 2.5D characters.
- Combining with render2d: poly cannot import render2d (the layering rule is poly → core), so this
  is only an example and tests: in `tests/synthetic`, a `PolyScreen` is handed to `Stage.output`
  to draw, with a render2d HUD on top. The README describes this way of combining them.
- Tests: sprite flipping, clipping and blending; line endpoints and dithering; billboards face the
  camera at any camera angle; the picture hash after combining with Stage.
- Harbor Night: the HUD icons (cargo list) become sprites; the symbol above a guard's head when
  alerted is a billboard. The symbol must be original, not an exclamation mark; see the
  originality checklist in `PLAN-harbor-demo.md`.

### P3: lighting (3 days)

- `Geometry.normals`: one normal per corner (optional). When present, lighting is computed once
  per vertex and drawn gouraud or texture-shaded; when absent, it is computed once per face as
  now.
- `computeVertexNormals(geometry)`: averages the normals of adjacent faces, in integers.
- New shapes: `cylinderGeometry`, `sphereGeometry`, for testing and showing smooth lighting.
- `scene.lights`: up to 3 directional lights, replacing the single `scene.light`, matching the
  GTE's light matrix. The API is experimental and can change outright; Harbor Night is updated
  with it.
- Fog: by default it follows the hardware, darkening textured faces. An option
  `fog.mode: 'mix'` is added that lets textured faces also fade into the fog colour. This is not
  an effect the hardware can do (it costs one more addition per pixel), and the docs must say so.
- Tests: the pixel difference on a flat surface with and without vertex normals; the sum and the
  cap of 3 lights; the result of `computeVertexNormals`; the colour of `mix` fog at a middle
  depth.
- Harbor Night: the dock lantern becomes a second light source; the characters' bodies use vertex
  normals.

### P4: textures (2 days)

- `polyTexture` gets a `depth` option:
  - `4`: 16 colours (the current approach)
  - `8`: 256 colours
  - `15`: direct colour, texels are a `Uint16Array`
- Texture window: `subTexture(tex, x, y, w, h)` returns a texture that shares the same texels and
  repeats only inside a sub-block of the atlas (the sub-block's sides are powers of 2). This way
  one atlas can hold several repeating surfaces.
- raster: one set of span functions per colour depth, with no branches in the hot loop.
- Tests: the pixels of each of the three colour depths; the edges of sub-block repetition; an
  error when a sub-block goes past the atlas.
- Performance: compare the speed of the three colour depths in the bench.

### P5: near plane and drawing area (2 days)

- `PolyRenderer` gets a `near` option:
  - `'drop'`: drop the whole face (the current approach)
  - `'subdivide'`: large faces, or faces crossing the near plane, are cut into four pieces,
    recursively down to a given depth; only small pieces still behind the near plane are dropped.
    This is what games of the time did, and it also reduces affine texture distortion along the
    way.
  - `'clip'`: really clip the face to the near plane. This is not what was done at the time, but
    it is the most robust.
- `renderer.render(scene, camera, fb, { viewport: { x, y, w, h } })`: draws only inside one
  rectangle of the picture, and the projection centre moves to the middle of that rectangle. The
  raster's clipping changes from the whole picture to a rectangle. Used for split screens,
  minimaps and sub-screens.
- Tests: the result of each of the three modes with the camera right against a wall; less texture
  distortion after subdivision (comparing pixels with a checkerboard texture); pixels outside the
  viewport are unaffected.
- Performance: set a proper face count cap for `subdivide`, and measure the worst case in the
  bench.

### P6: animation and models (1 week)

- `AnimationClip`: each track names an object, a property (for example `rotation.x`,
  `position.y`) and keyframes `[frame, value]`, with integer linear interpolation.
  `clip.apply(root, frame)` applies the pose to the scene. The frame being played is decided by
  the game state, so replays match.
- Model import: a build-time tool that converts OBJ (perhaps a subset of glTF later) into integer
  positions, faces, uv and normals, written out as JSON or a JS module. No floating-point parsing
  at run time.
- Texture conversion: PNG to CLUT textures (reduced to 16 or 256 colours). This needs a PNG
  decoder, and render2d already has `decodePng`; see open question 2.
- Tests: interpolation edges and looping; the same frame gives the same pose; a small OBJ file
  converts to a fixed result.
- Harbor Night: the guards' and hero's walking and crouching become clips, replacing the
  hand-written swaying in `models.mjs`.

### P7: render to texture (3–4 days)

- Light version: a `RenderTarget` is a `Framebuffer15` that can be used as a 15-bit texture. First
  `renderer.render(scene2, camera2, target)`, then `material.map = target.texture`. Used for
  mirrors, monitor screens and water reflections.
- No VRAM model. Textures and the picture are stored separately and, as now, are not part of the
  snapshot.
- Tests: the picture hash after drawing into a target and mapping it onto a face; the target size
  must be a power of 2.
- At the end of this phase, decide whether to build the full VirtualGpu; see open question 1.

## Every phase

- Add new APIs to `EXPERIMENTAL` in `scripts/api-report.mjs`, run `npm run api`, write the
  CHANGELOG "Unreleased" entry, update the README's poly table.
- Tests go in `tests/synthetic/poly*.test.mjs`, with synthetic data only, and at least one
  picture hash per phase. When `poly.test.mjs` passes 800 lines, split it by topic (for example
  `poly-raster`, `poly-scene`, `poly-2d`).
- Keep coverage at lines 95% and branches 90% or above.
- Harbor Night's picture hashes are re-recorded only after a deliberate change, with the reason
  in the commit; the state hash must not change.
- File and function lengths follow CLAUDE.md: hot loops may only be split "per row" or "per
  span", never "per pixel".
- Performance: add a poly benchmark in `bench/` (one Harbor Night frame, and a stress scene of 800
  textured crates), and compare before and after each phase. Keep Harbor Night under 2 ms per
  frame.

## Changes involved

| Area                                 | Change                                                                                                                                                                     |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/poly/src`                  | New files: `PolySpans.ts` (P1), `Draw2d.ts` (P2), `Billboard.ts` (P2), `Animation.ts` (P6), `RenderTarget.ts` (P7); changes to raster, renderer, geometry, scene, material |
| `packages/poly/bin` or `scripts/`    | Model and texture conversion tools (P6; for the location see open question 2)                                                                                              |
| `tests/synthetic`                    | Splitting the poly tests, the render2d combination test (P2)                                                                                                               |
| `bench/`                             | poly benchmark                                                                                                                                                             |
| `demos/harbor-night`                 | M3 uses the features from P1–P3 and P6                                                                                                                                     |
| `api/poly.api.md`, README, CHANGELOG | Updated every phase                                                                                                                                                        |

Not changed: the APIs of core, render2d, nes, snes and web, and the other games' golden tapes.

## Risks

| Risk                                                                 | Impact                                            | Mitigation                                                                                        |
| -------------------------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| More span function combinations (mode × colour depth × blend)        | Code bloat, or a slower hot loop                  | Dedicated functions for common combinations, a slower generic path for rare ones; watch the bench |
| `subdivide` makes the face count explode                             | Lower performance                                 | Cap the recursion depth and the total faces per frame                                             |
| No real hardware to compare against                                  | "Does it look like PS1" can only be judged by eye | Describe it as "32-bit style"; tests lock poly's own results                                      |
| Per-vertex lighting changes Harbor Night's picture                   | Picture hashes must be re-recorded                | Attach before/after comparison images to every re-recording, with the reason in the commit        |
| The model tool needs PNG decoding, which may break the layering rule | Unclean architecture                              | See open question 2                                                                               |

## Open questions

1. **Whether to build the full VirtualGpu after P7.** Recommended: stop at the light render
   target first, and build it when a game really needs VRAM behaviour (for example screen
   tearing, texture animation in VRAM).
2. **Where the model and texture conversion tools go.** Options:
   - (a) in `scripts/`, which can import render2d's `decodePng` but is not shipped with the
     package;
   - (b) in poly's `bin/`, with the clean-source test allowing bin to import render2d;
   - (c) poly carries its own small PNG decoder, but it would duplicate render2d's.
     Recommended: (a).
3. **Whether to build `fog.mode: 'mix'`.** It is not an effect the hardware can do. Recommended:
   build it, but say so in the docs, and keep `'darken'` as the default.
4. **Whether to keep the old name when `scene.light` becomes `scene.lights`.** Recommended: do not
   keep it; the API is experimental and only Harbor Night uses it so far.

## Later: gaps reported by the demos (2026-12-13)

The three demos (Lantern Duel, Cinder Tide, Moonlit Gallery) worked around some gaps on their own
while being written; these are filled in the engine afterwards:

- Filled: `transformSprite` (rotated and scaled sprites), `sprite`'s `fill` (a flat-colour
  silhouette, for shadows and the white hit flash), `semiTexture` (the whole texture blends),
  `Material.fog: false` (meshes and billboards unaffected by fog), the renderer's `backFaces` /
  `nearFaces` / `offPicture` counts, renderer options and `Camera.focal` / `near` can change
  between two renders, `Framebuffer15.dim` can take a rectangle, `resetCounts()` (viewport
  rendering does not clear the picture, so the counts accumulate and the caller resets them
  each frame), punctuation added to `FONT_3X5`, `AnimationClip.apply` remembers objects, and the docs
  explain that a negative scale can mirror.
- core adds `seedRandom` / `nextRandom` / `randomBelow` (xorshift32); Lantern Duel and Cinder Tide
  switch to it, with exactly the same numbers and unchanged tapes.
- Not done: a sub-pixel vertex option, oblique clip planes, T-junction cracks in `subdivide`.
  These three would change the core behaviour of the rasterizer or clipping, and are left to be
  planned separately later.
- Smooth fonts (2026-12-13): adds `VectorFont`, with the original stroke glyphs `SANS_STROKES`,
  rasterized at a given size with 4×4 sampling; edge pixels blend at 50% semi-transparency, the
  way 32-bit games of the time softened their fonts. The result is deterministic and still counts
  in the picture hash. All four demos' text switches to it; `PixelFont` stays for games that want
  a pixel style.
