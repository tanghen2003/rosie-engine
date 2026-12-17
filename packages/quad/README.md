# `@rosie-engine/quad`: drawing with quads, the other 32-bit way

Not every 32-bit console drew triangles. This package models the other kind, which stretched a whole
texture over four corners line by line, with no texture coordinates, over scroll and rotation
background planes. It draws poly scenes in quads too, and has a 32-slot FM and sample sound unit.
All maths is integer, so every engine draws the same pixels.

Part of [ROSIE](https://github.com/tanghen2003/rosie-engine), a TypeScript engine for browser games
that replay exactly, frame for frame. [Play the games and
demos](https://tanghen2003.github.io/rosie-engine/) in a browser.

**Status:** Extension tier, experimental and new: one demo so far. ROSIE is 0.x: a minor version may
change an API, and the
[CHANGELOG](https://github.com/tanghen2003/rosie-engine/blob/main/CHANGELOG.md) says how. It is
developed in spare time.

## Install

```sh
npm install @rosie-engine/core @rosie-engine/quad
```

ES modules with TypeScript types, for browsers and Node 20 or later. No runtime dependencies outside
the engine.

## Entry points

- `@rosie-engine/quad`: `QuadProcessor`, `PlaneUnit`, `QuadRenderer`, `QuadConsole` and its
  snapshots.
- `@rosie-engine/quad/audio`: the sound unit: 32 slots of samples or FM.

## Built with it

- [Saffron Run](https://github.com/tanghen2003/rosie-engine/tree/main/demos/saffron-run): a desert
  race.

## Documentation

- [Reference](https://github.com/tanghen2003/rosie-engine/blob/main/docs/packages/quad.md): every
  module, what it models and what it leaves out.
- [The ROSIE README](https://github.com/tanghen2003/rosie-engine#readme): how a game is built,
  replay and verification, the other packages.
- [API report](https://github.com/tanghen2003/rosie-engine/blob/main/api): every export with its
  stability label.

## License

MIT
