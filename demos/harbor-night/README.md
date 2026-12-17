# Harbor Night

An original 3D stealth demo in the style of the 32-bit consoles, built on
`@rosie-engine/poly`. Slip through a harbour after midnight, take the manifest and leave by
the gate without being seen. Guards walk their routes and look around, searchlights sweep
the quay, and footsteps carry: keep low behind the crates to stay quiet and out of sight.

| Being played                                                                                                            | Lamps on the quay                                                                                 | Searchlight cones                                                                                 |
| ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| <img src="../../docs/media/harbor-night-play.png" alt="Harbor Night being played: guards and searchlights" width="256"> | <img src="../../docs/media/harbor-night-1.png" alt="Harbor Night: lamps on the quay" width="256"> | <img src="../../docs/media/harbor-night-2.png" alt="Harbor Night: searchlight cones" width="256"> |

What it shows:

- **3D the way the era drew it.** Integer geometry, vertices snapped to whole pixels,
  affine textures and an ordering table instead of a depth buffer. The level is built from
  a text map with poly's `gridMesh`; the people are rigid box parts hung from joints, as
  32-bit games did before skinning.
- **Stealth rules as plain data.** Sight cones that stop at walls, crates that hide only a
  crouching player, footsteps, searchlights on fixed paths and a suspicion meter per guard,
  all in integers in the state.
- **A hardware panel** beside the screen: the strict hardware check's counts and report for
  each frame, a view of the era's 1024 x 512 video memory, and switches for how the
  picture is drawn (quad split, near plane, divide, fog, dither). The switches change only
  the picture, never the game, so replays and Verify are the same with any setting.
- **A sound card** that plays notes and a test tune through poly's sound unit
  (`@rosie-engine/poly/audio`); the tune's mixed samples hash the same in every browser.

```sh
npm run build:harbor   # → demos/harbor-night/dist-web/index.html (one self-contained page)
node demos/harbor-night/test/replay.test.mjs   # after tsc -b
```

Controls: arrows or WASD to move, Shift or C held to keep low (slow and quiet), Enter =
Start. A gamepad works too; the left stick sets the walking speed.

## Layout

```
src/content/   data only: the harbour map, guard routes and searchlights, textures drawn
               in code, the numbers that tune play
src/sim/       rules: the player, guards and their modes, lines of sight, footsteps and
               searchlights, the camera target, the phases of a run
src/present/   state → poly: the harbour as meshes, the figures, sight cones and
               suspicion bars, the HUD, the video memory view and the sound card's tune
src/host/      the browser page: input, the hardware panel, the sound card, replay and
               the determinism check
test/          a bot that takes the manifest unseen; stealth rules; the panel and sound
               card; replays checked against recorded state and picture hashes
```

The demo is plain JavaScript (checked with `// @ts-check`) on the built packages. The plan
is `docs/PLAN-harbor-demo.md` (in Traditional Chinese).
