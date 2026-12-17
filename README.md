# `@rosie-engine/nes`: a virtual NES

The NES picture and sound as state your game writes: a PPU with every nametable mirroring mode,
scroll splits, line writes and CHR banks, sprites with the 8-per-line limit, tile layers and
metasprites addressed by name and screen position, and sound commands. `PpuRenderer` draws the
picture; the 2A03 sound chip can be rendered as PCM.

Part of [ROSIE](https://github.com/tanghen2003/rosie-engine), a TypeScript engine for browser games
that replay exactly, frame for frame. [Play the games and
demos](https://tanghen2003.github.io/rosie-engine/) in a browser.

**Status:** Primary tier, mostly stable. Experimental: debug views, observations, sprite and CHR
atlases, `SheetRenderer`, `NesSpriteRaster`, `NesAssets`, `nes/apu`. ROSIE is 0.x: a minor version
may change an API, and the
[CHANGELOG](https://github.com/tanghen2003/rosie-engine/blob/main/CHANGELOG.md) says how. It is
developed in spare time.

## Install

```sh
npm install @rosie-engine/core @rosie-engine/nes
```

ES modules with TypeScript types, for browsers and Node 20 or later. No runtime dependencies outside
the engine.

## Entry points

- `@rosie-engine/nes`: `NesConsole`, `VirtualPpu`, `TileLayer`, `SpriteList`, `PpuRenderer`,
  `VirtualApu`, controllers and debug views.
- `@rosie-engine/nes/render2d`: draws an NES picture on a render2d `Stage` pixel for pixel, and the
  `STYLE_NES*` presets; only this entry needs `@rosie-engine/render2d`.
- `@rosie-engine/nes/apu`: the 2A03 sound chip as PCM (experimental).

## Built with it

- [Lumen Spire](https://github.com/tanghen2003/rosie-engine/tree/main/games/lumen-spire): a vertical
  platformer.
- [Firefly Night](https://github.com/tanghen2003/rosie-engine/tree/main/games/firefly-night): the
  NES limits at work, with a panel that switches them.

## Documentation

- [Reference](https://github.com/tanghen2003/rosie-engine/blob/main/docs/packages/nes.md): every
  module, what it models and what it leaves out.
- [The ROSIE README](https://github.com/tanghen2003/rosie-engine#readme): how a game is built,
  replay and verification, the other packages.
- [API report](https://github.com/tanghen2003/rosie-engine/blob/main/api): every export with its
  stability label.

## License

MIT
