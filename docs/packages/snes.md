# `@rosie-engine/snes`: virtual SNES hardware (experimental)

The modules of this package, what it models and what it leaves out. Its tier and status are in
the README's [package table](../../README.md#packages).

| Area            | Modules                                                                                                                                                                                                                                                                                                                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Virtual console | `SnesConsole` (video + audio + renderer as one 256x224 output), `VirtualSnesPpu` (64 KiB VRAM in words, 256-color CGRAM, 128-sprite OAM via `setSprites`, BG modes 0-7 (2, 4 and 6 with offset-per-tile; 5 and 6 hi-res), 8x8 and 16x16 BG tiles, map sizes up to 64x64, main/sub screens, color math, master brightness, mosaic, Mode 7 registers, `setHdma` per-scanline writes), `SnesRenderer` |
| Tiles & color   | `encodeTile`/`decodeTile`/`tilePixel` (2, 4 and 8 bpp planar), `mapEntry`/`readMapEntry`, `SnesTileBank` (deduplicates tiles, mirrored ones included), `sliceTiles`, `rgb15`/`toRgb15`/`rgb24`/`mixRgb15` (BGR555)                                                                                                                                                                                 |
| Mode 7          | `mode7Words` (pack the 128x128 plane), `mode7Matrix` (rotate and zoom), `mode7Perspective` (a perspective floor as one matrix per line through HDMA)                                                                                                                                                                                                                                               |
| Sound & input   | `VirtualSnesAudio` (eight-voice command model; `AudioSync` from core plays it), `SNES_PAD`/`SNES_BUTTON` (12 buttons), `SNES_KEYBOARD`, `SNES_GAMEPAD`                                                                                                                                                                                                                                             |

Windows: `ppu.window` holds two spans (moved per line through HDMA `target: 'window'`),
per-layer settings (enable, invert, or/and/xor/xnor), main and sub screen masks, and the
color window (`clip` to black, `prevent` math). Debug views: `drawSnesCgram`,
`drawSnesTiles`, `drawSnesBgMap` (the Mode 7 plane too), `snesSpriteBoxes`,
`snesSpritesPerLine`, `snesSpriteLoad` / `drawSnesSpriteLoad` (sprites and slivers per
line against the hardware limits); `observeSnesConsole` makes golden observations like the
NES one.

Sprite limits as the hardware has them: `renderer.spriteFlags` reports range over (more
than 32 sprites on a line) and time over (more than 34 slivers) per line, whatever
`spriteLimit` draws. `ppu.obj.firstSprite` rotates sprite priority (evaluation starts
there), and `SnesConsole.spriteDropOrder = 'hardware'` drops the front sprites' slivers on
a time over, as the PPU does, instead of the back ones (`'rosie'`, the default).

Offset-per-tile: in modes 2 and 4, BG3's tilemap is a table of scroll offsets for BG1 /
BG2, one per 8-pixel column (column scrolling, waves, falling columns). `optEntry` makes
an entry and `writeOffsetColumns(ppu, columns)` writes them where the PPU reads them.

Hi-res: `new SnesConsole({ hires: true })` draws a picture twice as wide (512x224;
`pixelAspect` 0.5). Modes 5 and 6 use 16-pixel-wide tiles and interleave the sub screen
(even half-pixels) with the main screen (odd); `ppu.pseudoHires` interleaves any mode;
other lines draw each pixel twice, so a game can switch to mode 5 for fine text with an
HDMA `'mode'` write. Sprites, windows and mosaic stay in 256-pixel units.
Interlace: `new SnesConsole({ interlace: true })` weaves both fields into a picture twice
as tall (256x448, or 512x448 with `hires`). `ppu.bgInterlace` gives modes 5 / 6 a BG line
per field (true 448-line detail); `ppu.objInterlace` shows every other sprite row, so
sprites look half as tall. HDMA lines stay field lines.

Direct color (`ppu.directColor`: 8bpp layers take BGR555 from the pixel and the map
entry's palette bits) and EXTBG (`ppu.extBg`: Mode 7's BG2 with per-pixel priority) are
off by default. HDMA can switch the BG mode (`target: 'mode'`) and a layer's tilemap or
tile address (`target: 'bgRegs'`) from a line on, e.g. a Mode 7 floor above a mode 1
status bar. Plan: `docs/PLAN-snes-fidelity.md`.

Not modelled: the CPU and the sound CPU, DMA and HDMA timing, changes in the middle of a
line, and the cartridges' enhancement chips. HDMA writes are plain data that apply from
their line onward. Like the NES APU, the sound unit holds commands, not waveforms.

`@rosie-engine/snes/dsp` (a separate entry point) models the sound DSP for a
sample-accurate path: `SnesDsp` plays BRR samples from 64 KiB of audio RAM on eight
voices with pitch, interpolation, ADSR / GAIN envelopes and volumes, noise, pitch
modulation and an echo with an 8-tap FIR in the same audio RAM, in integer maths at
32 kHz, so its output can be hashed in tests. It does not run SPC700 programs.
Songs are data (`SnesSong`: BRR instruments and notes by frame); `snesAramLayout` places
them in audio RAM and `SnesDspSource` plays them as a pure function of (track, frame), so
a seek after a rewind or rollback gives the same samples as playing on.
Samples come from WAV files through `rosie-brr in.wav out.brr [--rate N] [--loop SAMPLE]`
(or `encodeBrr` / `readWav` / `resamplePcm`), and `snesAramReport` lists what each part of
audio RAM uses, for a build log.
