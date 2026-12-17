# Docs

## Package reference

One page per package: its modules, what it models and what it leaves out. The
[README](../README.md#packages) has the overview, with each package's tier and status.

- [`@rosie-engine/core`](packages/core.md): the game loop, input, replay, netplay, `world2d`
- [`@rosie-engine/nes`](packages/nes.md): the virtual NES
- [`@rosie-engine/snes`](packages/snes.md): the virtual SNES
- [`@rosie-engine/web`](packages/web.md): browser host pieces
- [`@rosie-engine/render2d`](packages/render2d.md): the free 2D renderer
- [`@rosie-engine/poly`](packages/poly.md): 3D in the 32-bit console style
- [`@rosie-engine/quad`](packages/quad.md): drawing with quads

[CONTRIBUTING.md](../CONTRIBUTING.md) covers the repository layout, the layering rules and
the test suites.

## Design plans

The `PLAN-*.md` files are the working notes each part of the engine was built from: the
goals, the phases, what was measured and decided, and what was left out. They are written
in Traditional Chinese and kept as a record; where a plan and the code differ, the code and
the package reference above are current.

| Plan                                               | What it planned                                                                   |
| -------------------------------------------------- | --------------------------------------------------------------------------------- |
| [PLAN-render2d.md](PLAN-render2d.md)               | render2d: a general 2D renderer with optional NES / SNES style rules              |
| [PLAN-limits.md](PLAN-limits.md)                   | The consoles' hardware limits as options that can be relaxed one at a time        |
| [PLAN-nes-fidelity.md](PLAN-nes-fidelity.md)       | Bringing the virtual NES closer to the console: line writes, CHR banks, the APU   |
| [PLAN-snes-fidelity.md](PLAN-snes-fidelity.md)     | Bringing the virtual SNES closer: more BG modes, hi-res, interlace, the sound DSP |
| [PLAN-nes-limits-demo.md](PLAN-nes-limits-demo.md) | Firefly Night: a game that shows the NES limits as you play                       |
| [PLAN-poly-3d.md](PLAN-poly-3d.md)                 | poly: 3D in the style of the 32-bit consoles                                      |
| [PLAN-poly-effects.md](PLAN-poly-effects.md)       | poly's 3D and 2D effects of the era                                               |
| [PLAN-poly-fidelity.md](PLAN-poly-fidelity.md)     | Making poly a virtual console: the hardware check, video memory, the sound unit   |
| [PLAN-quad.md](PLAN-quad.md)                       | quad: the 32-bit console that drew with quads and background planes               |
| [PLAN-harbor-demo.md](PLAN-harbor-demo.md)         | Harbor Night, a 3D stealth demo on poly                                           |
| [PLAN-lantern-duel.md](PLAN-lantern-duel.md)       | Lantern Duel, a 3D fighting demo on poly                                          |
| [PLAN-cinder-tide.md](PLAN-cinder-tide.md)         | Cinder Tide, a 2D shooter on poly                                                 |
| [PLAN-moonlit-gallery.md](PLAN-moonlit-gallery.md) | Moonlit Gallery, the 32-bit 3D limits one exhibit at a time                       |

## Pictures

`media/` holds the README's screenshots and animations, rendered headless from the games'
bots and tapes by `npm run media`; `assets/` holds the logo.
