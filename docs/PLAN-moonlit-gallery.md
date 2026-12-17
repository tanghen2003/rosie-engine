# Moonlit Gallery: a showcase of 32-bit era 3D limits

Status (2026-12-13): the first version is done, in `demos/moonlit-gallery/` (plain JS, the same
structure as harbor-night).

## Scope

`firefly-night` shows off the NES limits; this demo takes the same idea to 3D in the 32-bit era.
It is a gallery at night with nine exhibits in a row, each showing one limit. The player walks
around with a free camera and can switch the mode in each exhibit. A split screen shows the
current mode on the left and the next mode on the right, so the two compare in the same picture.
Everything is drawn with the experimental `@rosie-engine/poly`, with original content.

## Controls

| Key                       | Action                                     |
| ------------------------- | ------------------------------------------ |
| Arrow keys / WASD         | Move forward and back, turn left and right |
| Q / E                     | Strafe                                     |
| R / F (PageUp / PageDown) | Look up, look down                         |
| Space / M                 | Next mode in this exhibit                  |
| X / V                     | Split screen on and off                    |
| Enter / N                 | Next exhibit (jumps to the best viewpoint) |
| Backspace / P             | Previous exhibit                           |

Gamepad: A mode, X split, Start / Select change exhibit, L / R strafe, the left stick turns and
walks with analogue control. Walking through a doorway into another exhibit also changes the
current exhibit.

Across the top of the screen are the exhibit number, its name and live counts (triangles, pixels
filled, and faces culled for three reasons: back-facing, too near, off screen). Across the
bottom are the mode name and two lines of description.

## What each exhibit shows

1. **Affine texture mapping** (MOSAIC FLOOR): the whole floor is one big face, plus a ramp and a
   wall. In AFFINE the checkerboard bends along the diagonal; SUBDIVIDED uses
   `near: 'subdivide'`, 16 pixels, 4 levels, and the bend almost disappears.
2. **Vertex snapping** (WOBBLE ROOM): a slowly turning three-tier block and thin hanging
   ornaments. WHOLE PIXELS is poly's own whole-pixel projection; HALF PIXELS draws at twice the
   size with twice the focal length, then takes every other point back, so vertices land on half
   pixels and the edges do not blur. The difference shows only in motion (measured outline
   jitter is about a fifth lower); still screenshots look almost the same.
3. **No depth buffer** (CROSSED SLABS): two slabs crossing in an X with interleaved depths (in
   any order one whole slab covers the other), a brick pillar through a sign, and a set of blocks
   from near to far handed to the ordering table. Three modes: 1024×4 (the default), 16×256
   (within one bucket, drawn in the order added, so far ones cover near ones), 4096×1.
4. **Near plane** (THE LONG WALL): the whole floor and a long brick wall along the west side are
   each a single big face that reaches behind the camera. In DROP both vanish entirely; CLIP
   clips them exactly; SUBDIVIDE drops only the small pieces in front, so the hole shrinks
   (subdivision leaves small cracks at T-junctions, as it did back then).
5. **15-bit colour** (DUSK BANNER): a dusk gradient banner made with vertex colours and a
   smoothly lit sphere. `fb.dither` toggles; with it off the colour banding shows.
6. **Semi-transparency** (GLASS CASES): four panes of glass in front of sixteen bright colour
   bars, each with one blend (B/2+F/2, B+F, B−F, B+F/4); below them a red and blue pair with
   blend and a red and blue pair with add, overlapping. The mode switches which one is nearer
   (drawn later): with blend the overlap colour changes, with add it does not.
7. **Texture colour depth** (THREE PAINTINGS): the same generated sunset, made into 16 colours,
   256 colours and direct colour with `quantizeTexture`. The large middle painting follows the
   mode; the two at the sides stay at 16 colours and direct colour for comparison. The fourth
   mode uses a `subTexture` texture window to repeat a 32×32 corner of the atlas over a big face.
8. **Lighting and fog** (STATUE ROW): a row of marble statues, each in a flat-normal and a
   corner-normal version. Modes: FLAT 1 light, GOURAUD 1 light, GOURAUD 3 coloured lights, fog
   darken (textured faces go black, the background is the fog colour), fog mix.
9. **Render target** (MONITOR AND MIRROR): the monitor shows another camera looking at the
   WOBBLE ROOM; the mirror reflects the camera across the mirror plane, draws into a render
   target, then puts it on with left-right flipped uvs. The mode switches between 128×64 and
   32×16 targets.

Resolution (320 versus 512 wide) is not done: the output is fixed at 320×240, and another demo
(`wide-picture`) already deals with wide pictures.

## Architecture

```
src/content/  data, no imports: the nine exhibits' names, modes, descriptions and best
              viewpoints (exhibits), the floor plan (map), movement settings (tuning),
              the generated textures and the painting (textures)
src/sim/      deterministic rules: keys, GridMap collision, the free camera, changing
              exhibits and modes (the state holds only integers and booleans)
src/present/  builds the scene once (hall: walls and floor tiles; rooms-a/b/c: the nine
              exhibits); each frame places objects from the state and picks the renderer
              settings, view draws (including the double sampling), hud draws the panels
src/host/     the browser page: input, the exhibit list, the determinism check
test/         bot (a fixed script that walks every exhibit and mode), replay (state and
              picture hash chains against expected.json; --record re-records), rules
              (movement, collision, changing exhibits, mode cycling)
```

- PolyRenderer's `buckets` and `zShift` are fixed at construction, so there is one renderer for
  each size; `nearMode` and the subdivision settings are set before each render. The half-pixel
  mode doubles the camera's `focal` for the time being.
- Each frame starts with `fb.resetCounts()`; in split screen the counts of the two viewport
  renders add up.
- Split screen draws twice with `render(..., { viewport })`, each time first setting the scene
  up for that half's mode.
- The render targets are redrawn every frame (visible or not), so the picture depends only on
  the state.
- About 4 ms a frame on Node (including the two render targets); HALF PIXELS mode is slower.

## Status

- Done: nine exhibits, split screen, HUD, the bot replay test and the rules test, a single-file
  build (`node demos/moonlit-gallery/build.mjs`, about 67 kB).
- Not done yet: registering the build script and a README section at the root, screenshots or animations, a resolution exhibit.
- The mirror is an approximation: there is no oblique clip plane, so a near value at about the
  mirror's depth cuts the wall away; seen at an angle the edges may not line up exactly.
