# Working on ROSIE

How the repository is laid out and tested. The [README](README.md) covers using the engine;
the package references are in [docs/packages](docs/packages).

## Repository layout

```
package.json            npm workspaces: packages/core, packages/nes, packages/snes, packages/web, packages/render2d, packages/poly, packages/quad, games/*
tsconfig.base.json      shared strict compiler options
tsconfig.json           solution file: project references (tsc -b)
packages/
  core/                 @rosie-engine/core — no dependencies
  nes/                  @rosie-engine/nes  — depends on core; its /render2d entry on render2d
  snes/                 @rosie-engine/snes — depends on core; its /render2d entry on render2d (experimental)
  web/                  @rosie-engine/web  — browser host pieces for any console; depends on core
  render2d/             @rosie-engine/render2d — general 2D software renderer; depends on core (experimental)
  poly/                 @rosie-engine/poly — 3D in the 32-bit console style; depends on core (experimental)
  quad/                 @rosie-engine/quad — drawing with quads, the other 32-bit way; depends on core and poly (experimental)
games/lumen-spire/      NES example game built on the engine (see its README)
games/saltwind-saga/    SNES example: an original JRPG demo (see its README)
games/glowmoth-hollow/  render2d example: an original platformer in STYLE_NES_LOOSE (see its README)
games/firefly-night/    NES limits demo: sprite flicker, slowdown, palette blocks (see its README)
demos/wide-picture/     NES pictures wider and taller than 256 x 240
demos/harbor-night/     a 32-bit style 3D stealth demo on poly (plain JS, docs/PLAN-harbor-demo.md)
demos/lantern-duel/     a 32-bit style 3D fighting game on poly (docs/PLAN-lantern-duel.md)
demos/cinder-tide/      a 32-bit style 2D shoot-'em-up on poly's sprites (docs/PLAN-cinder-tide.md)
demos/moonlit-gallery/  the 32-bit 3D limits, one exhibit each, switchable (docs/PLAN-moonlit-gallery.md)
demos/saffron-run/      a desert race on quad: an endless turned floor, quads, see-through tricks (plain JS)
demos/era-rift/         one game drawn as NES, SNES and 32-bit 3D at once, split by a moving rift or mixed (prototype)
demos/gpu-present/      experiment: console pictures shown by WebGL2, checked and timed (RESULTS.md)
demos/render2d-webgl/   render2d's software renderer and StageGl compared, pixel by pixel and timed
examples/               the smallest game, run headless (hello-stage.mjs)
tests/                  engine suites; import only by package name
bench/                  benchmark; imports only by package name
scripts/                API reports, release tags, README media (demo-media.mjs)
docs/                   design plans, the logo and README media
```

Each package's main entry is `src/index.ts`. Some have more, listed in the `exports` of their
`package.json`: `core/retro`, `core/world2d` and `core/lint`, `nes/render2d` and `nes/apu`,
`snes/render2d` and `snes/dsp`, `poly/audio` and `poly/console`, `quad/audio`. A package builds to `dist/` as plain
ES2020 JavaScript with declarations; no source maps, since the output reads almost line for
line like the source.

Rules, each enforced by a check:

| Rule                                                                                                                                                          | Enforced by                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `core` imports no package; the others import only core, except that `quad` also imports poly, and the `/render2d` entries of `nes` and `snes` import render2d | `clean-source.test.mjs`, ESLint, and the packages' declared dependencies |
| Relative imports stay inside their package                                                                                                                    | `clean-source.test.mjs`, ESLint                                          |
| Every source file is reachable from an entry point                                                                                                            | `clean-source.test.mjs`                                                  |
| No ROM address annotations (`$XXXX`)                                                                                                                          | `clean-source.test.mjs`                                                  |
| Tests and benchmark use the public API only                                                                                                                   | all imports are by package name                                          |

## Tests

| Suite                                                                                                                                                                                      | Covers                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `extracted-modules`, `nes-video`, `oam-audio`                                                                                                                                              | core and nes modules with synthetic data                                                                                                                                                                                             |
| `nes-fidelity`, `nes-wide`, `nes-apu-synth`                                                                                                                                                | Greyscale, emphasis, line writes and CHR banks; wide NES pictures; the sound chip's synthesized channels, songs and seeking                                                                                                          |
| `world2d`                                                                                                                                                                                  | Box overlap and movement through tiles and ledges against a one-unit-at-a-time reference; falling bodies; camera regions, pans and shake                                                                                             |
| `virtual-hardware`                                                                                                                                                                         | end-to-end: a made-up game runs 600 frames; replay, snapshot/restore and a `Math.random` catch                                                                                                                                       |
| `engine-requests`, `realtime-driver`, `replay-tools`, `ppu-debug`, `tile-layer`, `existing-games`, `graphics-helpers`, `buttons`, `snapshot-version`, `entry-points`, `deterministic-math` | 0.2.0–0.13.0 APIs                                                                                                                                                                                                                    |
| `web`                                                                                                                                                                                      | the web package in Node, with fake Web Audio, DOM events and canvas                                                                                                                                                                  |
| `optimization`, `golden-output`                                                                                                                                                            | optimized paths against 240 hashes recorded before optimization                                                                                                                                                                      |
| `snes-video`, `snes-wide`, `snes-debug`, `snes-modes`, `snes-dsp`, `hardware-features`                                                                                                     | SNES video, wide pictures, debug views, direct color / EXTBG / HDMA mode switches, the DSP, windows; NES sprite-0 hit                                                                                                                |
| `snes-opt`, `snes-hires`, `snes-interlace`, `snes-sprites`                                                                                                                                 | Offset-per-tile against a per-pixel reference; hi-res and interlaced pictures; the sprite limits per line and which slivers are dropped                                                                                              |
| `snes-brr-encode`, `snes-dsp-song`                                                                                                                                                         | BRR encoding, WAV reading, the audio RAM budget and `rosie-brr`; songs and effects on the DSP, with seeks equal to continuous play                                                                                                   |
| `big-picture`                                                                                                                                                                              | Pictures up to 640x360 on both consoles                                                                                                                                                                                              |
| `replay-safety`                                                                                                                                                                            | exceptions in `step` and `present`, a game's own input fields in tape files, snapshots that share objects with the state                                                                                                             |
| `rewind`, `rollback`, `analog-input`                                                                                                                                                       | rewind and saved states; netplay peers on a simulated network; analog axes                                                                                                                                                           |
| `web-host`                                                                                                                                                                                 | save slots, debug overlay, sampled audio and echo, `broadcastLink`                                                                                                                                                                   |
| `web-pcm`                                                                                                                                                                                  | `PcmStreamSink` with fake Web Audio: streaming, seeks, clock drift, hidden pages; pixel aspect                                                                                                                                       |
| `render2d`                                                                                                                                                                                 | Stage commands, exact transforms, clipping, tilemaps, text, golden pictures, rewind and load                                                                                                                                         |
| `render2d-camera`                                                                                                                                                                          | World coordinates, visibility, parallax and wrap, big maps, tile queries, camera follow, replay                                                                                                                                      |
| `render2d-style`                                                                                                                                                                           | Each style rule checked and enforced, presets, flicker, a replayed NES-style run with no violations                                                                                                                                  |
| `render2d-style-limits`                                                                                                                                                                    | The style rules for hardware limits (sprites, tiles, palettes, layers, effects), reported and enforced; the STRICT presets                                                                                                           |
| `render2d-gl`                                                                                                                                                                              | `stage.frame()`, batching, dropped sprite rows, line pixels, `StageGl` against a recording WebGL2 stand-in                                                                                                                           |
| `render2d-palette`                                                                                                                                                                         | Palettes, indexed images and tilemaps, cell attributes, `colorsPerTile` and `subPalettes`, packs, the WebGL plan                                                                                                                     |
| `render2d-nes`, `render2d-snes`                                                                                                                                                            | `drawNesTo` / `drawSnesTo` against the console renderers over random PPU states, pixel for pixel                                                                                                                                     |
| `stage-to-nes`                                                                                                                                                                             | Random frames that keep to `STYLE_NES_STRICT` convert with `stageToNes`, and `PpuRenderer` draws the same pixels; the reasons for frames that cannot                                                                                 |
| `nes-assets`                                                                                                                                                                               | NES tiles and palettes as render2d assets, drawn on a Stage against `PpuRenderer`, pixel for pixel                                                                                                                                   |
| `render2d-sound`                                                                                                                                                                           | `StageOutput` with NES and SNES sound units: AudioSync, snapshots                                                                                                                                                                    |
| `render2d-windows`                                                                                                                                                                         | Every window combination against a reference; per-row spans; the colour window                                                                                                                                                       |
| `render2d-composite`                                                                                                                                                                       | Colour math, brightness, 5-bit precision and mosaic against a reference; errors; the GPU fallback                                                                                                                                    |
| `render2d-affine`                                                                                                                                                                          | Affine tilemaps against plain tilemaps and the SNES renderer's Mode 7; style rules; WebGL                                                                                                                                            |
| `render2d-lines`                                                                                                                                                                           | Per-line scroll, palette lines and backgrounds against row-by-row drawing; style rules; WebGL and its software fallback                                                                                                              |
| `render2d-output`                                                                                                                                                                          | NES and SNES pictures copied exactly, options, a Stage in a Stage, style rules, presenting again, GPU uploads                                                                                                                        |
| `render2d-assets`                                                                                                                                                                          | PNG decoding (every colour type, depth, filter, compression level), asset packs, style checks, `rosie-pack`                                                                                                                          |
| `poly`, `poly-2d`, `poly-effects`, `poly-divide`                                                                                                                                           | Integer geometry, the 15-bit rasterizer, scenes and the ordering table; lines, tiles and sprites; blending, lights, fog and the near plane; the table divide                                                                         |
| `poly-gpu`, `poly-vram`, `poly-vram-import`, `poly-color-cycle-example`                                                                                                                    | Drawing through video memory against direct drawing, pixel for pixel; texture and color table layout; TIM files; the color cycling example                                                                                           |
| `poly-limits`                                                                                                                                                                              | Each hardware limit reported, the check never changing a pixel, enforced limits                                                                                                                                                      |
| `poly-spu`, `poly-spu-sequencer`, `poly-spu-vab`                                                                                                                                           | ADPCM, envelopes, voices, reverb and mixing; sequenced music; SEQ and VAB files                                                                                                                                                      |
| `poly-tools`                                                                                                                                                                               | Fonts, silhouettes, mirrored figures, renderer options and skip counts, keyframe clips                                                                                                                                               |
| `quad-raster`, `quad-planes`, `quad-processor`, `quad-renderer`, `quad-console`, `quad-audio`                                                                                              | Quads over four corners; planes against a pixel-by-pixel reference; commands and texture memory; poly scenes in quads; snapshots, rewind and each hardware limit; FM against a formula, loops, envelopes, songs and the sound stream |
| `clean-source`                                                                                                                                                                             | the layout rules above                                                                                                                                                                                                               |

The NES example game adds sim, present, layer, golden-behaviour (16,000 frames) and
snapshot-compatibility (a saved 0.9.1 snapshot) suites. The SNES example adds a bot that
plays to the ending and golden behaviour (6,000 frames).

`npm test` also compares the built API with `api/*.api.md` (see [Stability](README.md#stability)).

### Measurements

Measured (Node 20, `npm run bench`): a full-frame `PpuRenderer.render` with scrolling and 64
sprites takes 0.32 ms, about 2% of a 60 Hz frame. A 30-minute session of the example game
keeps about 1.8 MB of tape and hashes (`InputLog`, `HashLog`: about 13 bytes a frame), and
re-verifying it takes about 2.5 s of work, which `startVerify()` spreads across frames.

Measured in a desktop Chromium browser (example game, 1,644 animation frames of play on a
120 Hz display): the whole animation-frame callback (input, step, present, render, canvas
draw) takes 0.30 ms median, 1.7 ms at p95, 2.2 ms at p99 and 6.6 ms at most, with none over
8 ms. The JS heap is 4.6 MB. This is one machine, measured by hand rather than in CI.

Not verified: real touch phones, real gamepads (the web package is tested against fakes),
and low-end devices.

## Publishing to npm

Publishing is the maintainer's decision. A version on npm stays there: it can be deprecated,
but not taken back after 72 hours. Every package has the same version, from the release in
the CHANGELOG, and depends on the exact version of the others.

A release:

1. Move every package, and every engine dependency in `packages/*` and `games/*`, to the
   new version; refresh `package-lock.json` (`npm install --package-lock-only`); turn the
   CHANGELOG's Unreleased section into the release. `npm run check` must pass.
2. Commit, tag the commit `v<version>`, and run `node scripts/release-git-tags.mjs` for the
   per-package tags. Push main and the tags.
3. Publish to npm, in the order `core`, `render2d`, `web`, `poly`, `nes`, `snes`, `quad`, so
   each package's engine dependencies are there first.

The first version of a package is published from the maintainer's own machine, since npm
sets up trusted publishing only for a package that exists: an npm account with two-factor
authentication and an organization named `rosie-engine`, then `npx tsc -b` and
`npm publish --workspace packages/<name> --access public` for each package.

Later versions go through the Publish workflow (Actions → Publish → Run workflow). It runs
`npm run check`, publishes in dependency order with provenance, and skips a version that is
already on npm; run it with "dry run" first to see each package's files. It needs a trusted
publisher in each package's settings on npmjs.com (GitHub Actions, repository
`tanghen2003/rosie-engine`, workflow `publish.yml`). npm expects the first publish through a
new trusted publisher within two days, so add it when that version is ready.
