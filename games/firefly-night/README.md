# Firefly Night

An original catching game for the virtual NES that keeps the console's limits on. Run
along a garden at night and catch fireflies in a jar before dawn. The night gets busier as
it goes: swarms gather on one line, moths knock fireflies out of the jar, and the last
twenty seconds are a dawn swarm with more objects than the hardware can show. About a
minute and a half to play.

Each limit shows up on its own as the night fills:

- **8 sprites per scanline, 64 in OAM.** On a crowded line the ninth sprite is not drawn,
  and at dawn OAM runs out.
- **Flicker.** Sprites on full lines take turns, on alternate frames (the default) or
  rotating; the child is always drawn.
- **Slowdown.** Each frame's work is estimated in CPU cycles (`estimateWorkload`) and goes
  through `CycleBudget`. A frame that does not fit makes lag frames: the picture holds and
  the game runs slower. The costs are this game's own estimates; no 6502 runs.
- **Palette blocks.** The jar's light uses background palette 3 on whole 16x16 blocks around
  the child: it grows a block at a time as the jar fills, and gets brighter by a palette
  swap.
- **Scroll splits.** The score line stays put over the scrolling garden.
- **Two nametables.** With vertical mirroring the plane is only 30 tile rows tall. When
  the night ends (or any time, with the panel's "look up" switch) the view pans slowly up
  the tall trees into the morning sky; off a tile boundary 31 rows are on
  screen, so the top and bottom rows share one in VRAM, and the edge away from the scroll
  shows the wrong tiles and colours. A TV's overscan hid most of it (the panel can too). A
  few cartridges carried 2 KB of VRAM of their own (four-screen): switch to it in the
  panel and the same pan has no errors. The panel can also switch to horizontal mirroring:
  the plane is then 60 rows tall but 32 columns wide, so the vertical pan is clean and the
  horizontal scroll is not. The PPU can mask the left 8 px, so the wrong tiles show at the
  right edge, as in many games that scroll both ways.
- **One effect voice.** A sound effect cuts off a weaker one or is refused, and silences
  the music on the channels it takes.

The Hardware panel beside the screen charts sprites per scanline (level with the screen),
OAM use, each frame's estimated cycles and lag frames, and who has each sound channel. It
can switch the sprite limit, the flicker order, slowdown and the cartridge's VRAM, lay
the attribute grid over the screen, and hide the top and bottom 8 lines as a TV did. The switches go into the recorded input as host commands, so replays and
Verify show them on the same frame. One more switch plays the sound through the NES sound
chip's synthesized waveforms (`present/synth.ts` turns the music and effects into chip
scores for `NesApuSynth`); it is the page's only, as sound is not part of the game's state.

The edge errors, each frame drawn twice: with two nametables of VRAM (left) and with
four-screen VRAM, which has room for every row and column on screen (right).
`npm run media` picks the frame where the two differ most.

|                                                                                      | Two nametables                                                                                                                                                  | Four-screen VRAM                                                                                                                              |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Vertical mirroring, panning up: 31 rows on screen, 30 in VRAM                        | <img src="../../docs/media/firefly-night-edge-vertical.png" alt="Panning up with vertical mirroring: the bottom edge shows sky over the soil" width="256">      | <img src="../../docs/media/firefly-night-edge-vertical-four.png" alt="The same frame with four-screen VRAM: the soil is whole" width="256">   |
| Horizontal mirroring, scrolling: 33 columns on screen, 32 in VRAM (left 8 px masked) | <img src="../../docs/media/firefly-night-edge-horizontal.png" alt="Scrolling with horizontal mirroring: the tree at the right edge turns into sky" width="256"> | <img src="../../docs/media/firefly-night-edge-horizontal-four.png" alt="The same frame with four-screen VRAM: the tree is whole" width="256"> |

`node scripts/demo-media.mjs --wav` writes the golden tape's sound through the synthesized
waveforms to a WAV file.

Not modelled: the CPU itself (costs are estimates, not counted cycles), changes in the
middle of a scanline, OAM decay, and the APU's timing (its interrupts and the CPU cycles the
DMC takes). By default the browser plays a light approximation of the chip's sound; the
synthesized waveforms are a switch on the panel.

```sh
npm run build:firefly    # → games/firefly-night/dist-web/index.html (one self-contained page)
node games/firefly-night/test/run.mjs
npm run golden:firefly   # re-record the golden tapes (known-good builds only)
```

Controls: arrows or A/D to run, Space/Z/X/W/Up to jump (hold for higher), Enter = Start,
M = sound on or off.

## Layout

```
src/content/   data only: pixel art as text and palettes (art.ts), the night's pacing and
               the CPU cost table (tuning.ts), music and sound effects (sound.ts)
src/sim/       rules: state and host commands, the child, the view, the parts of the
               night, fireflies, moths, slowdown (cpu.ts)
src/present/   state → virtual NES: the scrolling garden and the jar's light, the score line
               and banners on scroll splits, OAM in flicker order, sound requests, the
               sound as chip scores for the synth switch (synth.ts)
src/host/      the browser page: input, the hardware panel, the attribute grid, replay and
               the determinism check
test/          a bot that catches fireflies; rules, replay, flicker, slowdown, light and
               sound checks; golden tapes (every frame's picture hash, events and sound)
```

The plan, with what each part shows, is `docs/PLAN-nes-limits-demo.md` (in Traditional
Chinese).
