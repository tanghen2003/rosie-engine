# `@rosie-engine/web`: browser host pieces

What a browser page needs around a ROSIE game: keyboard, touch and gamepad input into an
`InputMapper`, a canvas for any console's picture, Web Audio sinks for chip sound and PCM streams, a
`requestAnimationFrame` loop, save slots in localStorage and a debug overlay.

Part of [ROSIE](https://github.com/tanghen2003/rosie-engine), a TypeScript engine for browser games
that replay exactly, frame for frame. [Play the games and
demos](https://tanghen2003.github.io/rosie-engine/) in a browser.

**Status:** Primary tier, mostly stable. Experimental: `BroadcastLink`, `DebugOverlay`, `SaveSlots`.
ROSIE is 0.x: a minor version may change an API, and the
[CHANGELOG](https://github.com/tanghen2003/rosie-engine/blob/main/CHANGELOG.md) says how. It is
developed in spare time.

## Install

```sh
npm install @rosie-engine/core @rosie-engine/web
```

ES modules with TypeScript types, for browsers and Node 20 or later. No runtime dependencies outside
the engine.

## Entry points

- `@rosie-engine/web`: `bindInput`, `ConsoleCanvas`, `ChipAudioSink`, `PcmStreamSink`,
  `runFrameLoop`, `SaveSlots`, `DebugOverlay`.

## Built with it

- [Glowmoth
  Hollow](https://github.com/tanghen2003/rosie-engine/blob/main/games/glowmoth-hollow/src/host/main.ts):
  a complete browser host in about 130 lines.

## Documentation

- [Reference](https://github.com/tanghen2003/rosie-engine/blob/main/docs/packages/web.md): every
  module, what it models and what it leaves out.
- [The ROSIE README](https://github.com/tanghen2003/rosie-engine#readme): how a game is built,
  replay and verification, the other packages.
- [API report](https://github.com/tanghen2003/rosie-engine/blob/main/api): every export with its
  stability label.

## License

MIT
