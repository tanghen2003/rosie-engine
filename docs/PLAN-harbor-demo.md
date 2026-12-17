# Plan: Harbor Night, a 32-bit style 3D stealth demo

Status (2026-12-12): M1 and M2 are done; drawing and grid collision now use the experimental
`@rosie-engine/poly`. Working name `harbor-night`.

- M1: map, movement and collision, follow camera, procedurally generated textures, the hero's
  jointed model (with a walk swing), title and results screens, bot replay test
  (`demos/harbor-night/test/replay.test.mjs`, run along with `--games`). About 1 ms a frame in
  Node. `npm run build:harbor` produces `demos/harbor-night/dist-web/index.html`.
- M2: three guards (patrol, look around, investigate, search, chase), cone of vision (crates block
  it only while crouching), suspicion, footsteps, two searchlights, a manifest and two
  checkpoints, return to a checkpoint after being caught, a results grade (GHOST, SHADOW, LOUD).
  The translucent vision cones on the ground (`B/2 + F/2`) and the searchlight spots (`B + F`)
  were brought forward to M2, because the game is not playable without them. The bot first
  simulates each stretch of path on a copy of the state, walks it only if it is safe, and
  otherwise waits or backs off; it finishes the level without ever raising an alert. The rules
  also have `test/rules.test.mjs`, which tests them one by one.
- Switch to poly (the `poly-engine` branch): `render3d/`, `present/view.mjs` and
  `content/font.mjs` are deleted, in favour of the package's `PolyView`, `prism`, `fan`,
  `drawRig`, `GridMap`, `PixelFont` and `PolyScreen`. The state hash is unchanged. The frame hash
  changed once: the ground triangles used to have a colour only on their first corner, and
  flat-colour mode takes the colour of the topmost corner, so cones whose apex pointed down were
  darker and the searchlight spots drew only their lower half. Now all three corners are
  coloured, and `test/expected.json` has been re-recorded.
- Later the presentation layer moved to poly's three.js-style API: the scene (level, cones, spots,
  characters) is built once, and each frame updates positions from the state, then calls
  `renderer.render`. The hand-written per-face brightness became the scene's ambient light,
  directional light and fog, so the frame hash was re-recorded once more; the state hash is
  unchanged.
- Next: M3 (vertex lighting, fog, HUD finishing, sound).

## Positioning

- An **original demo playable directly in the browser**: a harbour warehouse at night, top-down
  oblique 3D stealth, finishable in about 3 minutes.
- What it borrows is a **genre** (3D stealth with a top-down camera, low-poly visuals of the
  32-bit era), not any existing game.
- It extends the Phase 0 spike (`spikes/poly-phase0`, since removed, see commit `e532eda`) and is
  written in plain JS as a **standalone demo**, in `demos/harbor-night/`.
  - No package during M1 and M2. After M2, the general parts of the demo are extracted into the
    experimental `packages/poly` (TypeScript), and the demo switches to it; the game rules and
    content stay in the demo.
- It keeps ROSIE's promises as usual: a pure `step`, fixed-point state, tape replay, state hash,
  and the same frame hash in Node and in the browser.

### Originality: what must not appear

Characters, names, place names and lines from existing works; hiding in a cardboard box; radio
call screens; a radar minimap; an exclamation mark popping over a head on being spotted, and its
sound; any imitated logo or UI layout.

The hero, guards, warehouse and art are all original; textures are generated in code, like the
spike's crates.

## Gameplay

| Item        | Content                                                                                                                                                        |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Goal        | Sneak into the warehouse from the dock end, get a manifest, then walk to the exit at the other end                                                             |
| Map         | One area, about 24×16 cells (64 units a cell): containers, crate stacks, walls, two searchlights                                                               |
| Controls    | Arrow keys move; hold to crouch (slow, silent, shorter detection range); release to walk (with a footstep radius); optional analogue stick (`FrameInput.axes`) |
| Guards      | 3, patrolling along waypoints, stopping to turn their heads and look around                                                                                    |
| Vision      | A cone: angle and range, blocked by crates and walls (integer raycast on the grid). Crouching shortens the range                                               |
| Sound       | Within the footstep radius of walking, guards turn towards the source to investigate                                                                           |
| Searchlight | Sweeps the ground along a fixed path; being lit goes straight to alert                                                                                         |
| States      | Patrol → suspicious (investigate) → alert (chase) → back to patrol. Suspicion has a meter that rises faster the longer you stay in view                        |
| Failure     | Being caught restarts from the nearest checkpoint (two checkpoints)                                                                                            |
| Results     | Clear time, times spotted, grade                                                                                                                               |

## Visuals

- 320×240, BGR555, 4×4 dithering, reusing the spike's raster and ordering table.
- **Camera**: top-down oblique, panning with the hero, no rotation. The map is cut into a few
  camera zones; entering a new zone moves the camera there smoothly. A top-down camera almost
  never meets the near plane, so plain culling is enough.
- **Lighting**: each vertex colour is the sum of nearby lights (integer); dark inside the
  warehouse, bright under the lamps; depth-cue fog fades to deep blue in the distance.
- **Vision cones**: translucent triangle fans drawn on the ground, coloured by state (patrol,
  suspicious, alert). The raster needs a new translucency mode (`B/2 + F/2` or additive).
- **Characters**: jointed rigid models (head, body, arms, legs), one matrix per part, swinging
  while walking. The hero is about 60 triangles, a guard about 60.
- **Visible 32-bit traits**: affine texture warping (the sides of large containers near the
  camera), vertex jitter, ordering-table sorting overlaps.
- Budget: under 1,000 triangles a frame, leaving plenty of headroom for mid-range laptops and
  phones.

## Architecture

The same layers as games/, only as `.mjs`:

```
demos/harbor-night/
  index.html  build.mjs  README.md
  src/
    content/   map grid, waypoints, model vertices, texture generators, tuning (data only, no imports)
    sim/       state, step, player, guards, vision, noise, searchlight (fixed-point, pure)
    render3d/  gte, raster, ordering table (copied from the spike and extended; the spike stays as a record)
    present/   scene, camera, lighting, models, hud
    host/      main: canvas, DomInput, ChipAudioSink, restart and tape download
  test/
    replay.test.mjs   the bot plays from start to finish, comparing the state hash and the frame hash chain
    expected.json
```

- The game is a core `GameModule` running on `GameHarness`, so tapes, snapshots and
  `firstDivergence` all work directly.
- The sim uses integers only: coordinates in 1/16 of a cell, angles in core's `ANGLE_UNITS`
  (4096 = one turn), trigonometry with `fixedSin` / `fixedCos` / `fixedAtan2`, distances with
  `isqrt`.
- Sound goes through `AudioSync` → `ChipAudioSink`: footsteps, suspicion, alert, ambient waves
  and a short background tune.
- lint: add `demos/harbor-night/src/sim/**` to the `files` of `DETERMINISM_RULES` in
  `eslint.config.mjs`.

## Milestones

| Milestone | Content                                                                                                        | Estimate |
| --------- | -------------------------------------------------------------------------------------------------------------- | -------- |
| M1        | Map, hero movement and collision (grid AABB), follow camera, map geometry and textures                         | 3–4 days |
| M2        | Guard patrols, vision raycast, sound, suspicion and alert state machine, searchlights, checkpoints and results | 4–5 days |
| M3        | Vertex lighting, fog, translucent vision cones, jointed character animation, HUD, sound                        | 3–4 days |
| M4        | Bot and replay test, `build:harbor`, README section and screenshot or GIF, deployment                          | 2–3 days |

About 2.5–3 weeks in total. At the end of each milestone the game must be playable and checked in
the browser.

## Acceptance

1. Playable from start to finish, in about 3 minutes; being spotted and restarting flow smoothly.
2. The bot tape gives the same state hash and frame hash chain in Node as in Chromium, Firefox and
   Safari (filling in the Firefox and Safari checks that Phase 0 lacked).
3. Under 4 ms a frame on an M1 Pro; a steady 60 fps on a mid-range device.
4. Screenshots show affine warping, vertex jitter and sorting overlaps.
5. `npm run check` still passes, and the existing games' golden tests are unchanged.

## Out of scope

- No package, no changes to the API of core or the console packages.
- No second area, hiding spots, items, combat or knocking out guards.
- No near-plane subdivision, Z-buffer or perspective correction.
- Deployment (GitHub Pages or itch.io) is a public release; decide at M4.

## Risks

| Risk                                                              | Response                                                                                                                       |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Tuning the vision, sound and chase AI takes a long time           | Guards have only waypoints and straight-line chasing, no pathfinding; on losing the target they return to the nearest waypoint |
| Plain JS has no types; the demo gets hard to maintain as it grows | Split files by the length rules in CLAUDE.md; `// @ts-check` with JSDoc types                                                  |
| The top-down camera makes the 32-bit traits hard to see           | Set one camera zone close to a large container, so the affine warping is deliberately visible                                  |
| Too much like an existing game                                    | Check the UI and art against the Originality list; in reviews describe only the genre, never name a game                       |
