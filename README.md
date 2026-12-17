# `@rosie-engine/poly`: 3D in the 32-bit console style

3D with the look of the 32-bit consoles, written like three.js: build a scene once, move its objects
from the game state each frame, and render it. All maths is integer, textures are affine, an
ordering table replaces the depth buffer, and colours are 15-bit with dithering, so every engine
draws the same pixels. It also models the era's limits, its video memory and its sound unit.

Part of [ROSIE](https://github.com/tanghen2003/rosie-engine), a TypeScript engine for browser games
that replay exactly, frame for frame. [Play the games and
demos](https://tanghen2003.github.io/rosie-engine/) in a browser.

**Status:** Extension tier, experimental as a whole: demos only. ROSIE is 0.x: a minor version may
change an API, and the
[CHANGELOG](https://github.com/tanghen2003/rosie-engine/blob/main/CHANGELOG.md) says how. It is
developed in spare time.

## Install

```sh
npm install @rosie-engine/core @rosie-engine/poly
```

ES modules with TypeScript types, for browsers and Node 20 or later. No runtime dependencies outside
the engine.

## Entry points

- `@rosie-engine/poly`: scenes, meshes, cameras, lights, the renderer, figures and grid maps with
  collision and lines of sight.
- `@rosie-engine/poly/console`: the era's GPU as a virtual device: pictures, textures and colour
  tables in video memory.
- `@rosie-engine/poly/audio`: a sound unit of the era: 24 voices of compressed samples, envelopes,
  reverb and sequenced music.

## Built with it

- [Harbor Night](https://github.com/tanghen2003/rosie-engine/tree/main/demos/harbor-night): stealth.
- [Lantern Duel](https://github.com/tanghen2003/rosie-engine/tree/main/demos/lantern-duel): a
  fighting game.
- [Cinder Tide](https://github.com/tanghen2003/rosie-engine/tree/main/demos/cinder-tide): a 2D
  shooter.
- [Moonlit Gallery](https://github.com/tanghen2003/rosie-engine/tree/main/demos/moonlit-gallery):
  the era's 3D limits, one exhibit each.

## Documentation

- [Reference](https://github.com/tanghen2003/rosie-engine/blob/main/docs/packages/poly.md): every
  module, what it models and what it leaves out.
- [The ROSIE README](https://github.com/tanghen2003/rosie-engine#readme): how a game is built,
  replay and verification, the other packages.
- [API report](https://github.com/tanghen2003/rosie-engine/blob/main/api): every export with its
  stability label.

## License

MIT
