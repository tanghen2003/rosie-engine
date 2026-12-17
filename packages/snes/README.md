# `@rosie-engine/snes`: a virtual SNES

The SNES picture and sound as state your game writes: 64 KiB of VRAM, BG modes 0-7 with Mode 7
rotation and perspective floors, per-line HDMA writes, two windows, colour math, mosaic, hi-res and
interlace, 128 sprites, and an eight-voice sound command model. `SnesRenderer` draws the picture;
the sound DSP with BRR samples can be rendered as PCM.

Part of [ROSIE](https://github.com/tanghen2003/rosie-engine), a TypeScript engine for browser games
that replay exactly, frame for frame. [Play the games and
demos](https://tanghen2003.github.io/rosie-engine/) in a browser.

**Status:** Extension tier, experimental as a whole: one game so far. ROSIE is 0.x: a minor version
may change an API, and the
[CHANGELOG](https://github.com/tanghen2003/rosie-engine/blob/main/CHANGELOG.md) says how. It is
developed in spare time.

## Install

```sh
npm install @rosie-engine/core @rosie-engine/snes
```

ES modules with TypeScript types, for browsers and Node 20 or later. No runtime dependencies outside
the engine.

## Entry points

- `@rosie-engine/snes`: `SnesConsole`, `VirtualSnesPpu`, `SnesRenderer`, tiles and colours, Mode 7
  helpers, `VirtualSnesAudio`, controllers.
- `@rosie-engine/snes/render2d`: draws a SNES picture on a render2d `Stage`, and the `STYLE_SNES*`
  presets; only this entry needs `@rosie-engine/render2d`.
- `@rosie-engine/snes/dsp`: the sound DSP with BRR samples, as PCM.

## Built with it

- [Saltwind Saga](https://github.com/tanghen2003/rosie-engine/tree/main/games/saltwind-saga): a JRPG
  demo with Mode 7, HDMA and colour math.

## Documentation

- [Reference](https://github.com/tanghen2003/rosie-engine/blob/main/docs/packages/snes.md): every
  module, what it models and what it leaves out.
- [The ROSIE README](https://github.com/tanghen2003/rosie-engine#readme): how a game is built,
  replay and verification, the other packages.
- [API report](https://github.com/tanghen2003/rosie-engine/blob/main/api): every export with its
  stability label.

## License

MIT
