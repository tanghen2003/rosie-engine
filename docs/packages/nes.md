# `@rosie-engine/nes`: virtual NES hardware

The modules of this package, what it models and what it leaves out. Its tier and status are in
the README's [package table](../../README.md#packages).

| Area            | Modules                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Virtual console | `NesConsole` (video + audio + renderer as one output; `spriteLimit`), `VirtualPpu` (CHR, nametables with every mirroring mode, palette RAM, OAM, scroll, `setScrollSplits`), `TileLayer` (the background in tile coordinates on the 64x60 plane: `set`/`get`, `setRow`, `setColumn`, `fill`, `drawMap`, `drawBlock` metatiles, `setPalette`/`fillPalette`; wraps and packs attributes for you), `SpriteList` (sprites and metasprites by screen position and named flips), `setTile`/`tilePixel` (tile graphics drawn as text), `setPalettes` (palettes by name), `PpuRenderer`, `VirtualApu` (music and effect state; `AudioSync` sends changes to an `AudioSink`) |
| Video helpers   | `NesNametableLayout`, `NametableMemory`, `NesVramQueue`, `NesChrRam`, `NesPaletteRam`, `ChrTileAtlas`, `SpriteAtlas`, `SheetRenderer`, `NesSpriteRaster`, `NesOamBuilder`, `OamMemory`, `GraphicsPrimitives`                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Sound chip      | `@rosie-engine/nes/apu` (experimental, its own entry): `NesApuSynth` plays the console's sound commands as PCM with the 2A03's rules (two pulses with duty, envelope and sweep, triangle with its linear counter, noise with its 15-bit shift register, DMC delta samples, frame counter, the non-linear mixer); scores are register writes per video frame; `scoreFromNotes` writes one from notes                                                                                                                                                                                                                                                                 |
| Timing & input  | `NesFrameClock` (NTSC/PAL constants and frame counters), `NesController` (button bits, default bindings)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Debug views     | `PpuDebugViews`: nametable plane, pattern tables, palette RAM, scroll segments, sprite boxes and sprites per line, as RGBA buffers and plain data                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Testing         | `observeNesConsole`: one golden observation per frame (pixel hash, events, music, effect)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

Sprite-0 hit is reported after each render (`renderer.sprite0Hit`: where sprite 0 first met the
background), for ports that place a split there. The sprite overflow flag is computed when
asked: `nesSpriteOverflow(ppu)` gives the first line where the hardware sets it, with its
evaluation bug that reads tile, attribute or X bytes as Y (`'ideal'` gives the bug-free
line), so games that never read it do not bundle it.

The mask's greyscale and colour emphasis bits (`mask.greyscale`, `mask.emphasis`) change
every colour, backdrop included. The system palette may hold 64 colours (the emphasis sets
are then derived, an approximation) or 512 (eight measured sets, used as they are).

Mid-frame register changes are plain data from the start of a line, as games make them in
the horizontal blank: scroll through `setScrollSplits`, and mask, pattern tables and palette
through `setLineWrites` (the same shape as the SNES's `setHdma`, kept in snapshots). A PPU
takes them with the option `lineWrites: NES_LINE_WRITES`
(`new NesConsole(palette, 'vertical', { lineWrites: NES_LINE_WRITES })`), so games without
them do not bundle their check and cursor. In render2d, colour line writes (palette,
greyscale, emphasis) become `paletteLines`, which `STYLE_NES_STRICT` reports, so such a
frame is outside STRICT; layer, clipping and pattern table writes stay inside it.

A CHR ROM larger than the 8 KiB of pattern tables can be switched in banks of 1, 2, 4 or 8
KiB (`new NesConsole(palette, 'vertical', { chr: new ChrBanks({ rom, bankSize }) })`, `setChrBank`, and
`{ target: 'chrBank' }` line writes to switch under a status bar), as mapper boards do;
snapshots hold the bank numbers and the ROM's hash, not the ROM.

Not modelled: changes in the middle of a line, and the rest of a mapper (program banks,
its IRQ counter: scroll splits and line writes stand for what it is used for).
`VirtualApu` holds sound commands, not waveforms; `NesApuSynth` turns them into PCM on the
playback side (a pure function of the command state, so rewinds sound the same), without
the DMC's CPU cycle theft or the APU's interrupts.
