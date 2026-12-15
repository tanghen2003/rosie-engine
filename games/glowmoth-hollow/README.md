# Glowmoth Hollow

An original platformer, the sample game for `@rosie-engine/render2d`. Carry the light
through the hollow to the way out: gather glowseeds, come down on beetles, keep clear of the
spikes and light the lanterns (checkpoints) on the way. About half a minute to play
through.

It is drawn with `STYLE_NES_LOOSE`: NES colours, a 256x240 picture and 8-pixel tiles, but
no limit on sprites per line, effects or scaling. Every frame of the bot's run has no style
violations; the debug panel (`) shows what the strict NES rules would object to (only the
scaled title letters).

```sh
npm run build:glowmoth    # → games/glowmoth-hollow/dist-web/index.html (one self-contained page)
node games/glowmoth-hollow/test/run.mjs
npm run golden:glowmoth   # re-record the golden tapes (known-good builds only)
```

Controls: arrows or A/D to move, Space/Z/X/Up to jump (hold for higher), Enter = Start,
R = rewind three seconds. A gamepad works too.

## Layout

```
src/content/   data only: the level (level.ts), pixel art as text (art.ts), a 5x7 font
src/sim/       rules: state, the tile map (render2d's tileMap), collisions (core/world2d),
               moth physics in 1/16 pixel, beetles, checkpoints, a Camera2d in the state
src/present/   state → render2d Stage: two parallax layers, the level, objects, HUD,
               title and clear screens
src/host/      the browser page: input, canvas, rewind, determinism check, debug panel
test/          a bot that plays to the door; strict-style, replay, rewind and rule checks;
               golden tapes (every frame's picture hash and events)
```

## What it found in render2d

See `docs/PLAN-render2d.md`, Phase 5.
