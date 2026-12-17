# Saffron Run

Two laps of a desert trail on a sand skiff, built on `@rosie-engine/quad`: the 32-bit
console that drew with quads. Pass the gates in order before time runs out; each gives
time and wind, and dust devils spin you round.

| Being played                                                                                                                 | A dust devil                                                                                                                         | The evening                                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| <img src="../../docs/media/saffron-run-play.png" alt="Saffron Run being played: a sand skiff on a desert trail" width="256"> | <img src="../../docs/media/saffron-run-1.png" alt="Saffron Run: the desert shows through a dust devil beside the trail" width="256"> | <img src="../../docs/media/saffron-run-2.png" alt="Saffron Run: a gate late in the second lap, in evening light" width="256"> |

What it shows:

- **Quads, not triangles.** Every face of the skiff, the gates, rocks and palms is one whole
  texture pulled over four corners. Shadows are meshes of every other pixel, the only kind
  of see-through a quad has over the planes.
- **The background chip's planes.** The endless desert is a single rotation plane that
  repeats to the horizon under the same camera as the quads. The sky, the far tableland
  (which shimmers row by row in the heat) and the text are scroll planes.
- **A hardware panel** that turns every layer on and off, changes how the sail is drawn,
  and shows what each frame asked of the hardware against its limits. The switches change
  only the picture, never the game.
- **Music and effects on the sound unit** (`@rosie-engine/quad/audio`): FM instruments,
  tunes written as text, and the sand under the skiff. The sound follows the state, so a
  rewind or replay sounds the same.

The bot's run gives the same pixels and the same sound samples in Node, Chromium, Firefox
and WebKit (`npm run test:browsers`).

```sh
npm run build:saffron   # → demos/saffron-run/dist-web/index.html (one self-contained page)
node demos/saffron-run/test/replay.test.mjs   # after tsc -b
```

Controls: ← → or A D to steer, ↑, W or Z to go, ↓ or S to brake, Space or X to use the wind
(faster, also on sand), Enter = Start. A gamepad works too.

## Layout

```
src/content/   data only: the trail, textures and plane colors, instruments, tunes as
               text, the numbers that tune play
src/sim/       rules: the course worked out from its data, the skiff, gates, bumps and
               dust devils, the phases of a run
src/present/   state → quad: the desert floor, the sky planes, the models, the HUD
               plane, the title, the sound of each frame
src/host/      the browser page: input, the hardware panel, sound, replay and the
               determinism check
test/          a bot that finishes both laps; rules and sound; replays checked against
               recorded state, picture and sound hashes, in Node and in browsers
```

The demo is plain JavaScript (checked with `// @ts-check`) on the built packages. The plan
for the quad package is `docs/PLAN-quad.md` (in Traditional Chinese).
