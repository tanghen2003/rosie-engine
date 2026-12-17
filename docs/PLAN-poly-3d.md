# Plan: a 3D virtual console in the style of the 32-bit / 128-bit era (PS1, PS2 style)

Status (updated 2026-12-10):

- The Phase 0 spike is done; the results were in `spikes/poly-phase0/RESULTS.md` (since removed,
  see commit `e532eda`): performance passes (about 2,100 textured triangles, 4.1 ms in Node,
  4.4 ms in Chromium), and the picture hashes in Node and Chromium agree. Firefox and Safari are
  not yet checked.
- Phase 4 (analogue input) was done in 0.14.0 (`a8235da`): `FrameInput.axes`, tape version 4,
  web's `STANDARD_AXES`.
- 2026-12-12: the `poly-engine` branch opened an experimental `packages/poly` (its whole API
  marked experimental), drawn out of Harbor Night (`docs/PLAN-harbor-demo.md`). It is a
  **renderer plus tools**, not a virtual console: no VRAM, GPU commands or snapshots. The API
  follows three.js: `Scene`, `Mesh`, `Camera`, `PolyRenderer.render`; the scene graph lives only
  in the presenter, not in the game state. It covers part of Phase 2 (4.12 matrices, ordering
  table, a camera facing any direction, backface culling, directional and ambient light, depth
  cue fog) and the drawing part of Phase 1 (six triangle modes, CLUT textures, dithering, two
  kinds of semi-transparency), plus grid map collision with `gridMesh`, and a bitmap font.
  Phase 1's VRAM model, texture pages and mask bit, and Phase 2's vertex lighting (today it is
  one light value per face) and 3D collision are not done yet.
- 2026-12-13: the plan to complete the effects is in `docs/PLAN-poly-effects.md`
  (semi-transparency, 2D, lighting, texture colour depth, near plane, animation, render to
  texture).
- The other phases have not started.

## Goals and non-goals

**Goals**

- Let ROSIE games do 3D in a "PS1 style" while keeping today's promises: a pure `step`, a state
  hash every frame, tape replay, `firstDivergence`, golden tests.
- As with NES/SNES: what is modelled is the **hardware limits and the look of the picture**, not
  the CPU or the BIOS.
- Later, add a "PS2 style" profile on the same 3D core.

**Non-goals**

- No emulator; no reading of any original BIOS, discs or formats.
- No emulation of the MIPS CPU, PS2 VU0/VU1 microcode, or EE/IOP timing.
- The PS2 profile does not get a separate engine (reasons in "PS2 profile").

## Naming

"PlayStation", "PS1" and "PSX" are all tied to Sony's trademarks. The public packages use
neutral names:

| Working name            | Content                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------------ |
| `@rosie-engine/poly`    | 3D core: fixed-point geometry, virtual GPU (32-bit profile), software rasterizer, ordering table |
| `@rosie-engine/poly-gl` | WebGL2 back end for the 128-bit profile (starts only in Phase 7)                                 |

Docs and the README describe them as "32-bit era" and "128-bit era". The names are still to be
decided (see "Open questions").

## Parts of the current architecture that carry over directly

| Existing                                                    | Use                                                                                               |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `GameModule` / `GameHarness` / `ReplaySession` / `TapeFile` | Completely unchanged. A 3D game is still `init` / `step` / `present`                              |
| `DeterministicMath`: `ANGLE_UNITS = 4096`                   | Exactly the PS1 GTE's angle unit (4096 = one turn). `fixedSin`, `fixedCos`, `isqrt` used directly |
| `RasterOutput`, `SnapshottableOutput`                       | The new `PolyConsole` implements both, and `web`'s `CanvasOutput` draws it unchanged              |
| `AudioSink` / `AudioSync` (command model)                   | SPU-style sound uses the same command model                                                       |
| `CycleBudget`, `estimateWorkload`                           | Used for per-frame budgets of polygons and GPU fill                                               |
| `DETERMINISM_RULES` in `core/lint`                          | Keeps blocking functions like `Math.sin`; 3D games need this even more                            |

The dependency rules do not change: `poly` imports only `core`, and `poly-gl` imports only `core`
and `poly`.

## Architecture overview

```
game step()  ──(fixed-point state)──▶ snapshot/hash  (not affected by rendering)
game present() ─▶ PolyConsole
                    ├─ gte:  fixed-point matrices, rotTransPers, lighting, depth cue
                    ├─ ot:   ordering table (primitive lists in buckets by Z)
                    ├─ gpu:  VirtualGpu — 1024×512×16-bit VRAM, CLUT, texture page,
                    │        primitive commands, semi-transparency, dithering, draw/display area
                    ├─ raster: software rasterizer → RGBA (RasterOutput.render)
                    └─ spu:  VirtualSpu (command model → AudioSink)
```

The key point: **the game state is all fixed-point**, and rendering happens only in `present`
and `render`. So even if the PS2 profile draws with the GPU, the state hash and replay stay
deterministic; the GPU only affects the golden picture tests.

## Phases

Estimates assume one developer who knows this repo; the numbers are very rough and are to be
re-estimated after Phase 0.

### Phase 0: Spike, deciding whether to do it (1–2 weeks): done, see `spikes/poly-phase0/RESULTS.md`

A spinning textured cube plus a floor, 320×240, running on `FixedFrameClock`.

- Minimal fixed-point matrices and `rotTransPers` (4.12 format, using core's
  `fixedSin`/`fixedCos`)
- A minimal software rasterizer: flat and textured triangles, affine UVs, integer vertex
  coordinates
- An ordering table, no Z-buffer
- 4×4 dithering to 15-bit colour

**Acceptance (decision gate)**

1. Performance: in Node (`npm run bench`) and in a browser on a mid-range laptop, measure "how
   many textured triangles a frame can draw while holding 60fps". The target is 2,000 or more,
   the usual order of magnitude for PS1 games.
2. Determinism: the same tape gives the same state hash and the same picture hash in Node,
   Chrome, Firefox and Safari.
3. Picture: affine warping, vertex jitter and sorting overlap are visible.

If any item fails, stop and re-evaluate (for example switch to WebGL with shaders to imitate
it).

### Phase 1: VirtualGpu (3–4 weeks)

A PS1-style "video chip", in the role of `VirtualSnesPpu`.

- 1024×512 16-bit VRAM, with the framebuffer inside VRAM too (double buffer = two display areas)
- Textures: 4bpp/8bpp CLUT, 15-bit direct; texture page and texture window
- Primitives: flat/gouraud triangles and quads, textured versions, 2D sprite/rect, line
- 4 semi-transparency modes, mask bit
- draw offset, clip area, dithering switch
- `PolyConsole implements RasterOutput, SnapshottableOutput`

**Hard parts**

- **Snapshot size**: VRAM is 1MB, and copying it whole on every `snapshot()` is too heavy. It
  needs dirty-region tracking or run-length compression. `SnapshotVersion` starts at 1.
- **Near-plane clipping**: the real hardware does not clip and draws huge polygons. Decide
  whether to reproduce this problem, subdivide, or simply cull, and make it an option.

Tests: `tests/synthetic/poly-video.test.mjs`, with a picture hash for each primitive and each
blend mode.

### Phase 2: Geometry library (GTE style) (2–3 weeks)

- `Mat3Fixed`, `Vec3Fixed` (4.12), `rotTransPers`, `normalClip` (backface culling), average Z
- Lighting: light matrix and colour matrix, depth cue (fog)
- Ordering table helpers: bucket count, Z scaling, the rule for "order within one bucket"
  (deterministic)
- 3D camera: follow, look at a target; the shape of the `ScrollCamera` API can serve as a
  reference
- **3D collision**: fixed-point AABBs, spheres and capsules against triangle meshes, plus a
  spatial partition of the mesh. This is the most underestimated part of the work.

All pure functions, usable in `step`, and covered by the lint rules.

### Phase 3: Asset pipeline (3–4 weeks)

Build-time Node tools that output plain data, in line with the current `build.mjs`:

- glTF import → vertices quantised to fixed-point, triangles and quads packed
- Textures → quantised to a 16-colour or 256-colour CLUT (dithering optional)
- Texture page packer: fits textures and CLUTs into the 1024×512 VRAM and reports an error when
  they overflow, like the real limit
- Animation: start with **segmented rigid models** (one matrix per part, the most common on the
  PS1), leaving skinning for later
- Budget report: polygon count and VRAM use per model

Blender can be used to make test assets, but all assets must be original; no copyrighted models.

### Phase 4: Analogue input (1 week, touches core): done in 0.14.0

- `FrameInput` gains an optional field `axes?: number[]`, with integer values -128..127
  (recorded only after quantising, so replay agrees)
- `web`'s `DomInput` reads gamepad axes and quantises them; the dead zone is handled on the host
- The tape format version goes up, and old tapes read as before
- It changes core's public API: write a CHANGELOG entry and migration notes, run `npm run api`

### Phase 5: VirtualSpu (2 weeks)

- A command model, connected like `VirtualApu` and `VirtualSnesAudio` through `AudioSync` →
  `AudioSink`
- A 24-voice limit and voice stealing rules (`SoundArbiter` can serve as a reference)
- Host side: Web Audio plays samples. In 0.14.0 `ChipAudioSink` can already play sampled
  instruments (loop points, pitch), add echo, and mute channels by `mutedChannels`, so it can be
  used as is; reverb, if it needs a ConvolverNode, is added later. Reverb is only on the host
  and does not affect state
- Tools: WAV → low sample rate samples; a 512KB sound memory budget report

### Phase 6: Example game (3–4 weeks)

Like `games/saltwind-saga`, a small original 3D game (for example third-person exploration of
one area plus simple combat), with:

- A bot that plays it from start to end in the tests
- Golden picture hashes
- Cross-browser replay checks

This is the key to checking whether the API is easy to use; without this step, the earlier API
is sure to have blind spots.

### Phase 7: 128-bit profile (PS2 style) (4–6 weeks, can be postponed)

The same `poly` geometry and asset pipeline, with a different back end:

- `poly-gl`: WebGL2, Z-buffer, perspective correction, bilinear, mipmaps
- 640×448, with optional interlace and the smearing of field blending
- The blend formula `(A - B) * C + D`, with `0x80` as alpha 1.0
- Relaxed budgets: 4MB of video memory, higher polygon counts
- Post-processing: fog, bloom, frame-buffer feedback

**Why not a separate engine**: the PS2 hardware is already close to "low-spec modern 3D", with
few hard limits to model; its "flavour" comes mainly from the art and the post-processing. A
separate engine would mostly mean rewriting Phases 2–3.

**Determinism**: the game state is still fixed-point and is not affected. The GPU picture
differs slightly across GPUs, so the golden tests change to:

- produce reference pictures at low resolution with `poly`'s software rasterizer, or
- compare GPU pictures with a tolerance (not a hash).

## Schedule overview

| Phase | Content                        | Rough estimate |
| ----- | ------------------------------ | -------------- |
| 0     | Spike and decision gate        | Done           |
| 1     | VirtualGpu                     | 3–4 weeks      |
| 2     | Geometry, camera, 3D collision | 2–3 weeks      |
| 3     | Asset pipeline                 | 3–4 weeks      |
| 4     | Analogue input (core)          | Done (0.14.0)  |
| 5     | VirtualSpu                     | 2 weeks        |
| 6     | Example game                   | 3–4 weeks      |
| 7     | 128-bit profile                | 4–6 weeks      |

A usable 32-bit profile (Phases 1–3, 5, 6): about 13–17 weeks. With Phase 7: about 17–23 weeks.
Phase 5 does not depend on 2 or 3 and can run in parallel.

## Changes involved

Three kinds: **changes to core's public API** (they affect existing games; the highest risk),
**registering a new package** (mechanical, but missing one check breaks things), and **brand-new
files**.

### A. core's public API (only Phase 4 touches it; done in 0.14.0, the table is kept as a record)

| File                               | Change                                                                                                                                                                                            | Compatibility                                                                           |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `packages/core/src/FrameInput.ts`  | `FrameInput` gains the optional field `axes?: number[]` (integers -128..127); `validateFrameInput` checks it                                                                                      | Optional field, old data unchanged                                                      |
| `packages/core/src/CompactLog.ts`  | The current fast path only recognises frames with "only `held`" (5 bytes a frame). Frames with `axes` fall to the slow path, storing an object every frame. A compact `HeldAxes` format is needed | Internal format, does not affect tapes                                                  |
| `packages/core/src/TapeFile.ts`    | The v2 frame `{ h, e?, c? }` gains `a?`; the `[count, held]` run compression must also consider unchanged axes. May need to go to version 4                                                       | Old tapes (v1, v2, v3) must read as before; existing goldens and hashes must not change |
| `packages/core/src/InputMapper.ts` | `sampleFrame()` must be able to carry axes (a new `setAxis(index, value)` or a similar API)                                                                                                       | New method                                                                              |
| `packages/core/src/GameHarness.ts` | `checkInput` is covered automatically through `validateFrameInput`; no change expected, but add a test to confirm                                                                                 | —                                                                                       |

The rest of core does not change. The 3D maths goes in `poly`, not core, because only `poly` needs
it (core's rule is to depend on nothing and stay small).

### B. web (Phases 4, 5)

| File                                | Change                                                                                                                                    |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/web/src/DomInput.ts`      | Done in 0.14.0: `bindInput`'s `axes`, `deadZone`, `STANDARD_AXES`, `quantizeAxis`                                                         |
| `packages/web/src/ChipAudioSink.ts` | 0.14.0 already supports sampled instruments, echo and channel muting, so no separate sink is needed; add ConvolverNode reverb when needed |
| `packages/web/src/CanvasOutput.ts`  | No change expected (through `RasterOutput`). Check the scaling for 640×448 interlace                                                      |

### C. Registering a new package (once for every new package)

| File                                      | Change                                                                                                                                                                                                                                                     |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`                            | Add `packages/poly` to `workspaces` (later `packages/poly-gl`, `games/<3d example>`); add the example game's tests to the `test` script; add `build:<game>`                                                                                                |
| `tsconfig.json`                           | Add the new package and game to `references`                                                                                                                                                                                                               |
| `eslint.config.mjs`                       | Add `@rosie-engine/poly` and `poly-gl` to core's `no-restricted-imports`; add `packages/poly/src/**` and the new game's sim directory to the `files` of `DETERMINISM_RULES`; list host-side modules (for example a canvas for asset previews) in `ignores` |
| `tests/synthetic/clean-source.test.mjs`   | Add `poly: [core, core/retro]` and `poly-gl: [core, poly]` to `allowed`; add both to `entries`. **Note**: this is the first time an engine package depends on a package other than core, so the README's rules table and this test's comments must change  |
| `scripts/api-report.mjs`                  | Add `poly` and `poly-gl` to `ENTRIES`; list every new module in `EXPERIMENTAL` first                                                                                                                                                                       |
| `api/poly.api.md`, `api/poly-gl.api.md`   | Generated by `npm run api`                                                                                                                                                                                                                                 |
| `tests/synthetic/entry-points.test.mjs`   | Add entry checks for the new package                                                                                                                                                                                                                       |
| `tests/golden/capture.mjs`, `hashes.json` | Add poly's synthetic picture goldens                                                                                                                                                                                                                       |
| `bench/run.mjs`                           | Add a rasterizer benchmark (needed from Phase 0)                                                                                                                                                                                                           |
| `README.md`                               | Package list, Layout, rules table                                                                                                                                                                                                                          |
| `CHANGELOG.md`                            | Added / Changed for each phase; migration notes for Phase 4                                                                                                                                                                                                |
| `docs/UPGRADE-*.md`                       | Only Phase 4 needs it (FrameInput and the tape version)                                                                                                                                                                                                    |

The coverage thresholds (95% lines, 90% branches) apply to the new package too, so the software
rasterizer's edge cases need thorough tests.

### D. Brand-new files

```
packages/poly/
  package.json  tsconfig.json  LICENSE
  src/
    index.ts
    PolyConsole.ts        RasterOutput + SnapshottableOutput
    VirtualGpu.ts         VRAM, primitive commands, blending, dithering
    VramSnapshot.ts       dirty-region snapshot
    SoftwareRaster.ts     affine triangles, gouraud, integer vertices
    OrderingTable.ts
    FixedMat.ts           4.12 matrices and vectors, rotTransPers
    Lighting.ts           light/color matrix, depth cue
    Camera3d.ts
    Collision3d.ts        AABB, sphere, capsule, triangle mesh, spatial partition
    RigidModel.ts         segmented models and animation
    VirtualSpu.ts         command model, 24 voices
    PolyController.ts     analogue + digital buttons
packages/poly-gl/         Phase 7
tools/poly-assets/        glTF, textures, VRAM packing, budget report (build-time, Node)
games/<3d example>/       Phase 6
tests/synthetic/poly-*.test.mjs
```

### Things that will not change

- `packages/nes`, `packages/snes`: not touched at all.
- `games/lumen-spire`, `games/saltwind-saga`: source, tapes and goldens unchanged. After Phase 4,
  their tests must be run once to confirm the hashes are the same.
- `StateHash`, `SnapshotVersion`, `FixedFrameClock`, `DeterministicMath`: used directly.

## Main risks

| Risk                                         | Impact                                                                        | Response                                                                                                   |
| -------------------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| TypeScript software raster too slow          | The 32-bit profile has to move to the GPU, losing exactness and golden hashes | Measure first in Phase 0; if it fails, use WebGL with shaders to imitate affine and snap                   |
| 3D collision and camera work underestimated  | Phases 2 and 6 slip                                                           | Phase 6's game scope is kept small on purpose, with only one kind of terrain collision                     |
| VRAM snapshots too large                     | Saves and rewind slow down                                                    | Do dirty-region tracking in Phase 1                                                                        |
| A "Sprite" engine doing 3D, unclear position | Confusing packages and docs                                                   | Decide whether it goes in this repo or a new one (see below)                                               |
| Changing core's `FrameInput`                 | Affects existing NES/SNES games                                               | Make the field optional, bump the tape version, read old tapes as before; existing goldens must not change |

## Open questions

1. **Where it lives**: in rosie-engine (the S in ROSIE is Sprite), or in a separate repo that
   shares `@rosie-engine/core`?
2. **Names**: `poly` / `poly-gl` are only working names.
3. **Priority of the PS2 profile**: only after Phase 6, or skip the example game and do it first?
4. **Performance target devices**: which machine exactly is Phase 0's "mid-range laptop", and
   should phones be included?
5. **Near-plane clipping default**: reproduce the hardware problem, subdivide, or cull?
