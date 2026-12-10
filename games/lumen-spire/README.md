# Lumen Spire

An original NES-style vertical platformer, built on `@rosie-engine/core` and
`@rosie-engine/nes` as a working example of the engine and of the recommended game
architecture. Graphics, music, sound effects and level design are original.

Carry the last lantern up an endless tower. Ledges are one-way; collect embers, land on wisps
to stomp them, and keep ahead of the darkness that rises faster the higher you climb.

```sh
npm run build:game    # → games/lumen-spire/dist-web/index.html (one self-contained page)
npm test              # engine suites + the game's suites
npm run golden:game   # re-record golden behaviour after an intended change
```

## Architecture

```
content/   tuning, art, sound          data only: every number, pixel and note; no imports
sim/       state, tower, player,       pure rules: (state, FrameInput) → state + events;
           camera, objects, step       integer maths, no I/O, no shared module state
present/   console, playfield,         state → virtual NES console; reads state only
           overlay, sprites, audio
host/      main                        browser wiring only: controls, sounds and page
                                       elements handed to @rosie-engine/web and
                                       core's ReplaySession
game.ts    createLumenSpire()          joins sim and present into a GameModule
```

Dependencies point one way: content ← sim ← present ← host. ESLint and
`test/layers.test.mjs` both enforce it, and the test also checks that `sim/` and `content/`
use no clock, randomness, DOM or floating-point maths functions.

- **State** (`sim/state.ts`) is plain data: the run, the climber (a record, since there is one),
  the camera, and an `ObjectTable` for everything else.
- **Objects** (`sim/objects.ts`) are table slots with behaviour looked up by kind:
  `behaviors[kind].tick` and `.touch`. Adding an object type is one table entry.
- **Events** are typed with their data (`{ type: 'stomp', x, y }`); `present/audio.ts` maps
  them to APU requests.
- **The tower** (`sim/tower.ts`) is a pure function of (seed, row). Each game instance owns
  its cache, so two instances share nothing.
- **Tuning** (`content/tuning.ts`) holds every gameplay number: physics, camera, tower
  difficulty, spawn rates, scores.

## Inside the engine (the page's inspector)

`host/inspector.ts` shows the engine at work, live, under the game:

| Tab         | Shows                                                                                                                                                                                      | Engine API                                                                                   |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Video       | The 512x480 nametable plane with each scroll-split band outlined, pattern tables, palette RAM, sprites per scanline; switches for background, sprites, the 8-sprite limit and sprite boxes | `VirtualPpu`, `TileLayer` (how the game draws it), `PpuDebugViews`, `NesConsole.spriteLimit` |
| Input       | The last 120 frames of buttons, marking presses and releases inside one frame                                                                                                              | `FrameInput`, `GameHarness.inputAt`                                                          |
| Objects     | The 32-slot object table and its active rows                                                                                                                                               | `ObjectTable`                                                                                |
| Sound       | Music, the effect voice and which channels it owns                                                                                                                                         | `VirtualApu`, `SoundArbiter`                                                                 |
| Performance | Cost of every animation frame against the 16.7 ms budget                                                                                                                                   | (host timing)                                                                                |

The replay card adds replay speed (`ReplaySession.replaySpeed`), Save tape (`encodeTape`) and
Load tape (`decodeTape`, `ReplaySession.playTape`).

The inspector only reads state; its display switches change how frames are drawn, never the
game state, so Verify still matches.

## Tests

| Suite                   | What it pins down                                                                                                                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `test/sim.test.mjs`     | Jump buffer, coyote time, variable jump, one-way landings, walls; camera rise and follow; ember, stomp, side contact, sparks, wall bounce, despawn; tower reachability over 40 seeds × 400 rows; phase rules |
| `test/present.test.mjs` | HUD and banner text, scroll splits, sprites (frames, flips, HUD culling), sound requests; `present` never changes state                                                                                      |
| `test/game.test.mjs`    | A bot climbs 6,000 frames; replay and JSON tapes match on every frame; snapshot/restore gives identical pixels; sub-frame taps                                                                               |
| `test/layers.test.mjs`  | Layer dependency rules and purity                                                                                                                                                                            |
| `test/golden/`          | Rendered pixels, events, music and sound for 4 tapes (16,000 frames) recorded before the refactor into layers; the layered version matches every frame                                                       |
