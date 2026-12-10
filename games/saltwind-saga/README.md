# Saltwind Saga

An original SNES-style JRPG demo built on `@rosie-engine/core`, `@rosie-engine/snes` and
`@rosie-engine/web`. The tide bell of Brinehollow has gone silent: talk to the elder, cross
the Saltwind Coast with Kael, Lyra and Bram, and beat the Bellwyrm in the Sunken Belfry.
About five to ten minutes to play through.

```sh
npm run build:saltwind   # → games/saltwind-saga/dist-web/index.html (one self-contained page)
node games/saltwind-saga/test/run.mjs
```

Controls: arrows or WASD to walk and move cursors, Z/Space = A (talk, confirm), X/Shift = B
(cancel, hold to run), C/Esc = party menu, Enter = Start, M = sound. A gamepad works too.

## Layout

```
src/content/   data only: party, monsters, skills, text (data.ts), maps (maps.ts),
               tiles, battle backdrops and font (tiles.ts, font.ts), sprites (sprites.ts),
               music and sound effects (sound.ts)
src/sim/       rules: state, field movement and talking, dialog, speed-gauge battles,
               scene fades. Integer maths and a seeded xorshift kept in the state.
src/present/   state → virtual SNES: tile sets, sprite packing, BG3 windows, field,
               battle, the Mode 7 title, audio commands
src/host/      the browser page: input, canvas, Web Audio, replay check, layer switches
test/          a bot that plays to the ending; replay and snapshot checks
               (test/shots.mjs writes PNG screenshots of scripted input, for development)
```

## SNES features used

- **Mode 7** on the title: a procedurally generated 1024x1024 sea, flown in perspective
  with one matrix per scanline (`mode7Perspective`).
- **HDMA**: the dawn sky, the window gradient (CGRAM writes per line), the cave darkness
  (fixed color per line) and the rippling shrine battle backdrop (scroll per line).
- **Color math**: haze added over the sea, darkness subtracted in the shrine, a dawn glow
  in the ending.
- **Mosaic and brightness** for the battle swirl and every fade.
- **Two BG layers per field tile**: the art uses all 16 colors per palette, but color 0 of a
  BG palette is transparent on the SNES; BG2 under BG1 holds each palette's color 0.
- The loaded BG tile set is remembered in a VRAM word, so console snapshots restore it.

All names, characters, maps, art, music and text are original.
