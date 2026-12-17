# Cinder Tide

An original side-scrolling shooter in the style of 32-bit era 2D, built on poly's 2D
drawing (`@rosie-engine/poly`, no 3D). Fly the Wren glider over a salt sea at sunset,
through waves of drones, moths, kites and barges, past the Spindle to the Tidewarden.

| Being played                                                                                                         | The Spindle                                                                                                          | The Tidewarden                                                                                                         |
| -------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| <img src="../../docs/media/cinder-tide-play.png" alt="Cinder Tide being played: the Tidewarden's laser" width="256"> | <img src="../../docs/media/cinder-tide-1.png" alt="Cinder Tide: the Spindle, a turned 256-color sprite" width="256"> | <img src="../../docs/media/cinder-tide-2.png" alt="Cinder Tide: the Tidewarden, its laser and its shadow" width="256"> |

What it shows:

- **The era's 2D, not its 3D.** 15-bit color, 16- and 256-color sprites, bosses turned
  and scaled as single sprites, explosions and lasers added to the picture, and shadows
  that are the sprite flattened in one grey and subtracted from the sea.
- **A backdrop in layers:** a gouraud sky that darkens through the stage, cloud banks drawn
  half and half, far mesas that shimmer row by row in the heat, and the sea.
- **Art made by code.** The small sprites are drawn as rows of characters; the bosses, the
  glow and the backdrop are painted by integer formulas with an integer noise hash, so
  every machine makes the same textures.
- **The stage as a script.** Waves come from a table of frames, paths and drops; the stage
  clock stops while a boss is on screen.

```sh
npm run build:cinder   # → demos/cinder-tide/dist-web/index.html (one self-contained page)
node demos/cinder-tide/test/replay.test.mjs   # after tsc -b
```

Controls: arrows or WASD to fly, Z or Space held to fire, X for a bomb (it clears the
bullets), Enter = Start and continue. P capsules widen your shot (four levels); B capsules
add a bomb. A gamepad works too.

## Layout

```
src/content/   data only: sprites as text, painted art, the stage script, the numbers
               that tune play
src/sim/       rules: the glider, shots and bombs, foes and their paths, bullets, the two
               bosses, hits and scoring, the phases of a run
src/present/   state → poly's 2D: the backdrop, the actors and their shadows, the HUD
               in poly's stroke font, flashes and fades
src/host/      the browser page: input, replay and the determinism check
test/          a bot that flies the stage to the clear; rules; replays checked against
               recorded state and picture hashes
```

The demo is plain JavaScript (checked with `// @ts-check`) on the built packages. The plan
is `docs/PLAN-cinder-tide.md` (in Traditional Chinese).
