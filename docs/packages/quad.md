# `@rosie-engine/quad`: drawing with quads (experimental)

The modules of this package, what it models and what it leaves out. Its tier and status are in
the README's [package table](../../README.md#packages).

Not every 32-bit console drew triangles. This package is the other kind, which
stretched a whole texture over four corners, line by line, with no texture coordinates, and
had a second chip for background planes ([docs/PLAN-quad.md](../PLAN-quad.md), in Chinese).

Saffron Run (`demos/saffron-run`, `npm run build:saffron`) is a race built on it. The desert
is one rotation plane that repeats to the horizon, the sky and the text are scroll planes,
and the skiff, gates and rocks are quads. Its hardware panel turns every layer on and off and
shows the limits; its music and effects run on the sound unit. The bot's run gives the same
pixels and the same sound samples in Node, Chromium, Firefox and WebKit.

| Being played                                                                                                         | A dust devil                                                                                                                 | The evening                                                                                                           |
| -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| <img src="../media/saffron-run-play.png" alt="Saffron Run being played: a sand skiff on a desert trail" width="256"> | <img src="../media/saffron-run-1.png" alt="Saffron Run: the desert shows through a dust devil beside the trail" width="256"> | <img src="../media/saffron-run-2.png" alt="Saffron Run: a gate late in the second lap, in evening light" width="256"> |

<img src="../media/quad-planes.png" alt="A wooden crate and a stone pillar with dithered shadows on a paved floor that runs to the horizon, two ridges of hills behind, and bands of see-through mist that pass in front of the crate and behind the pillar" width="480">

- `QuadProcessor` takes a frame's commands: textures at full size, stretched over a box or
  over any four corners (`sprite`, `scaled`, `quad`), and plain `polygon`, `outline` and
  `line`. Each can be half-transparent, half as bright or a shadow (`calc`), drawn at every
  other pixel (`mesh`), shaded by adding to the texture (`gouraud`), and clipped. Textures
  have colors of their own, a 16-color table, or numbers into the color memory, and must fit
  in 512 KiB (`QuadVram`).
- Pixels with numbers into the color memory choose one of four priorities, so a plane can
  pass between two sprites: above, the mist is in front of the crate and behind the pillar.
- `PlaneUnit` puts the sprites among up to four scroll planes and a rotation plane (or two
  rotation planes alone) by priority. Scroll planes 0 and 1 can be scaled and shifted row by
  row and column by column. `perspectivePlane` turns a rotation plane into a floor, as
  above. Layers can be mixed with what is behind them, have a color offset added, and be cut
  by two windows. `scripts/quad-planes.mjs` draws the picture.

<img src="../media/quad-scene.png" alt="A stepped stone shrine with four columns and a golden ball, among trees with dithered shadows, on a wide grass floor with a paved path" width="480">

- `QuadRenderer` draws a poly `Scene` with quads, one command a face: the same scene graph,
  shapes, lights and animation, with `QuadMesh` and `QuadSprite` for what has a texture.
  Each face takes a whole texture; `bakeTextures` (or `scripts/quad-textures.mjs`, from an
  OBJ model and a PNG) cuts a texture mapped by coordinates up into one per face. Light is
  added to the texture, so bright texels never go fully dark.
- `floorPlane` lays a rotation plane on the ground of the 3D scene, under the same camera:
  the grass above is one plane, not quads. `scripts/quad-scene.mjs` draws the picture;
  `bench/quad-scene.mjs` times a scene in quads and in triangles.

- `QuadConsole` is the two chips as a game's output. Its snapshots hold the planes' settings,
  the color memory, and the textures and maps with what is in them now, so a game can cycle
  colors or change a map in place and still be rewound. Blocks that did not change are shared
  from one snapshot to the next (`bench/quad-snapshot.mjs`).
- `quadViolations(console, QUAD_LIMITS_STRICT)` reports what the hardware could not have
  shown in a frame: too many commands or pixels, corners out of range, shading on palette
  colors, and planes that need more memory, or more reads of it, than there is. The budgets
  for commands and pixels are magnitudes from published figures, not measurements.

`@rosie-engine/quad/audio` is the sound unit, in an entry of its own:

- `QuadSound` has 32 slots and 512 KiB of sound memory. A slot plays a wave (8 or 16 bits,
  three kinds of loop) or noise, or moves the phase of another slot: FM, with any number of
  slots in a `SoundPatch`. Each has an envelope, a level, a pan, a slow vibrato and tremolo,
  and a send to the reverb. Given to a `QuadConsole`, it is in the console's snapshots.
- `sound.music` plays songs on the same slots, in the song format of poly's sequencer.
- `SoundMixer` makes 44.1 kHz stereo samples of the state, about 1 to 2 ms a frame with all
  slots busy (`bench/quad-audio.mjs`). `SoundPcmSource` streams them through web's
  `PcmStreamSink`, each note on its frame.

```js
const sound = new QuadSound();
sound.load('sine', sineWave());
sound.define('bell', [
  { wave: 'sine', ratio: 3.5, level: 24, out: 0, envelope: { fade: 30000 } },
  { wave: 'sine', by: 0, depth: 10, out: 6, envelope: { fade: 90000 } },
]);
sound.play('bell', { key: 72 });
```

## What quad models of the hardware

| Part          | How quad models it                                                                                                                                                                                                                 |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Quads         | Whole textures drawn forward over four corners, line by line, with the extra pixels of slanted lines; half-transparency, shadow, mesh, additive gouraud                                                                            |
| Sprite memory | 512 KiB for commands and textures, filled as they are loaded; wrong sizes and too much throw                                                                                                                                       |
| Planes        | Four scroll planes and up to two rotation planes, with scroll, size and perspective per line, scroll per column, two windows, priorities, mixing and color offsets                                                                 |
| Sound         | 32 slots of samples, noise or FM, modulation depth in powers of two, levels in 0.375 dB steps, pan in 3 dB steps, the LFO's speeds and depths                                                                                      |
| Limits        | `quadViolations`: budgets, corner range, plane memory and its reads, reduction (checks only)                                                                                                                                       |
| Not modeled   | The sound unit's effect processor (the reverb is poly's) and its rate tables (envelopes take times), the LFO's other shapes, mosaic, bitmap planes, high-resolution modes, the memory's addresses and timing, the second processor |

<img src="../media/quad-compare.png" alt="Three distorted checkerboards, drawn by poly on the left and quad on the right: poly's bend along the diagonal between its two triangles, quad's curve smoothly, and the half-transparent one is stippled" width="384">

The same corners in poly (left) and quad (right). Two triangles break the texture along
their shared side; a quad bends it as a whole. A turned half-transparent quad is stippled,
because its lines overlap and mix some pixels twice. `scripts/quad-compare.mjs` draws the
picture; `bench/quad.mjs` times both.
