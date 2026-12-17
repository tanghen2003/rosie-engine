# Plan: optional hardware limits (limit profile)

Status (2026-12-11): inventory only; no code has changed yet.

Related plan: `PLAN-render2d.md`. That one is "a general-purpose 2D renderer with optional style
rules"; this one is the "authentic mode" of the NES / SNES PPU. The two must use the same limit
names and the same check report format.

## Idea

Turn the NES and SNES hardware limits into switches that can be chosen one at a time:

- With nothing set, it follows the hardware; the existing games, tapes and golden tests do not
  change at all.
- Each limit can be relaxed on its own, for example "NES, a screen three times as large, everything
  else as is".
- Common combinations become presets, for example `NES_STRICT`, `NES_WIDE`, `NES_RELAXED`.
- Relaxed settings are written into the snapshot, so a replay always uses the same set of limits and
  determinism is not affected.

This approach already has precedents:

- Screen size: the default is the hardware value, `width` / `height` can make it larger, and they
  are written into the snapshot only when they differ from the default.
- Sprites per line: `spriteLimit` can be `true` (hardware), `false` (no limit) or a number, and it
  is already in the console's snapshot.

## Principles

1. **The default is the hardware.** A game that sets no limit must have exactly the same snapshot
   and hash as now.
2. **Only relaxed values are written into the snapshot**, as optional fields, so old snapshots still
   load (the same way as `width` and `oamXHigh`).
3. **Linked limits follow automatically, with no switch of their own.** For example, when the screen
   gets wider, the scroll plane and the sprite X bits widen with it; the game does not have to work
   them out.
4. **"Hardware check" mode**: the game runs with the relaxed limits and at the same time records
   where it goes past the real hardware, for example "line 112 has 11 sprites" or "600 CHR tiles
   used". The record shows in the debug overlay and does not affect the game state.
5. **The formats themselves are not relaxed.** Things like 2bpp tiles and BGR555 are where the
   "looks like an NES/SNES" comes from; relaxing them would mean switching to another console, so
   they are not switches.

## Columns

- **Now**: `optional` means a switch already exists; `fixed` means it is a constant today.
- **Cost**:
  - Low: change constants, validation and tests.
  - Medium: change a memory size or a renderer loop; the snapshot needs one more optional field.
  - High: touches the data format of tiles, tilemaps or OAM, and with it the API and the tools.
- **Snapshot**: how the snapshot changes once the limit is relaxed.

## NES list

| #   | Limit                           | Hardware value                                                       | Code                                                                                             | Now                                                                   | Cost                                                                                                                                                                                                                               | Snapshot                                      |
| --- | ------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| N1  | Screen size                     | 256×240                                                              | `VirtualPpu` `PPU_MAX_WIDTH/HEIGHT`                                                              | optional, at most 640×360                                             | low to medium (see "What a larger screen pulls along")                                                                                                                                                                             | already has `width` / `height`                |
| N2  | Sprites per line                | 8                                                                    | `PpuRenderer` `spriteLimit`                                                                      | optional, 1..64 or no limit                                           | —                                                                                                                                                                                                                                  | already in the `NesConsole` snapshot          |
| N3  | Total sprites (OAM)             | 64                                                                   | `VirtualPpu.oam` (256 bytes), `oamXHigh/oamYHigh`, the renderer loop, `SpriteList` `OAM_SPRITES` | fixed                                                                 | medium                                                                                                                                                                                                                             | `oam` grows, plus an optional `spriteCount`   |
| N4  | Sprite coordinate bits          | 8 bits each for X and Y                                              | `VirtualPpu` `oamXHigh` / `oamYHigh`                                                             | follows N1 automatically                                              | —                                                                                                                                                                                                                                  | already there                                 |
| N5  | Scroll plane                    | 512×480 (4 nametables)                                               | `VirtualPpu` `SCROLL_PLANE_*`, `TileLayer`                                                       | follows N1 automatically; 1024×480 for widths over 432                | heights over 360 need one more step: medium                                                                                                                                                                                        | `vram` grows                                  |
| N6  | CHR tiles                       | 2 pattern tables, 256 tiles each                                     | `VirtualPpu.chr` (8 KiB), `control.backgroundTable/spriteTable`                                  | fixed                                                                 | high: a nametable cell is only 1 byte and points to at most 256 tiles. The cheaper way is to imitate a mapper's bank switching: done, see `PLAN-nes-fidelity.md` F4 (`chr: new ChrBanks({ rom, bankSize })`, `chrBank` line write) | `chr` grows, plus a bank choice               |
| N7  | Palettes                        | 4 for the background, 4 for sprites, 3 colours plus transparent each | `NesPaletteRam` (32 entries), attribute 2 bits                                                   | fixed                                                                 | high: attributes and sprite attributes have only 2 bits for the palette number                                                                                                                                                     | `palette` grows, the attribute format changes |
| N8  | Palette granularity (attribute) | one palette per 16×16 pixels (2×2 tiles)                             | `TileLayer` attribute table                                                                      | fixed                                                                 | medium: can follow MMC5 and store a palette per tile                                                                                                                                                                               | one more optional array                       |
| N9  | Sprite size                     | all 8×8 or all 8×16                                                  | `control.spriteHeight`                                                                           | fixed (hardware behaviour)                                            | medium: letting each sprite choose needs one more attribute bit                                                                                                                                                                    | the `oam` format changes                      |
| N10 | System palette                  | 64 colours                                                           | `PaletteSetup`, `NesPaletteRam` (`& 63`)                                                         | colour values come from the caller; the index cap of 63 is fixed      | medium: going to 256 colours means a wider index                                                                                                                                                                                   | `palette` values get a larger range           |
| N11 | Sound                           | 5 channels, only 1 sound effect at a time                            | `VirtualApu` `NES_AUDIO_CHANNELS`, `SoundArbiter`                                                | fixed                                                                 | medium: allow several sound effects at once                                                                                                                                                                                        | the APU snapshot gets a field                 |
| N12 | VRAM upload per frame           | bound by the vblank time                                             | `NesVramQueue` `limit`, `NesChrRam` (one block per frame)                                        | time is not simulated; the queue cap is optional, no limit by default | low: add a budget counted in bytes                                                                                                                                                                                                 | no effect (it only limits writes)             |

Not switches: the 2bpp tile format, the 32×30 nametable layout, the palette RAM mirroring rules,
left 8 pixel clipping (already a hardware switch), mirroring, the 60/50 Hz frame rate.

## SNES list

| #   | Limit                  | Hardware value                                      | Code                                                                    | Now                                                    | Cost                                                                     | Snapshot                              |
| --- | ---------------------- | --------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------- |
| S1  | Screen size            | 256×224                                             | `VirtualSnesPpu` `SNES_MAX_WIDTH/HEIGHT`                                | optional, at most 640×360                              | low to medium (see "What a larger screen pulls along")                   | already has `width` / `height`        |
| S2  | Sprites per line       | 32 sprites, 34 8-pixel slivers                      | `SnesRenderer` `spriteLimit`                                            | optional, 1..128 or no limit                           | —                                                                        | already in the `SnesConsole` snapshot |
| S3  | Total sprites (OAM)    | 128                                                 | `VirtualSnesPpu.oam` (the 544-byte hardware format)                     | fixed                                                  | medium: store the extra sprites apart, leaving the 544 bytes as they are | an optional array                     |
| S4  | Sprite coordinate bits | X 9 bits, Y 8 bits                                  | `oamXHigh` / `oamYHigh`                                                 | follows S1 automatically (at most X 11 bits, Y 9 bits) | a larger screen needs more bits: low                                     | already there                         |
| S5  | Sprite sizes           | only one pair of sizes at a time (6 to choose from) | `OBJ_SIZES`                                                             | fixed (hardware behaviour)                             | medium: let each sprite choose                                           | OAM gets a field                      |
| S6  | VRAM                   | 64 KiB (32,768 words)                               | `VRAM_WORDS`, the 10-bit tile number in tilemaps (`SnesTiles` cap 1023) | fixed                                                  | high: both addresses and tile numbers must widen                         | `vram` grows                          |
| S7  | CGRAM / palettes       | 256 colours; 4bpp backgrounds 8 palettes×16 colours | `cgram`, tilemap palette 3 bits                                         | fixed                                                  | high: the tilemap format changes                                         | `cgram` grows                         |
| S8  | Tilemap size           | at most 64×64 entries                               | `mapSize` (ROSIE already has one more step: 128×64)                     | partly relaxed                                         | medium: add a larger `mapSize`                                           | already has a `mapSize` field         |
| S9  | Mode 7 plane           | 128×128 tiles (1024×1024 pixels), 256 tiles         | `SnesMode7` `MODE7_MAP_SIZE`                                            | fixed                                                  | medium to high: Mode 7 VRAM is interleaved and needs separate storage    | an optional field                     |
| S10 | Windows                | 2                                                   | `WindowRegs.spans`                                                      | fixed (hardware behaviour)                             | low to medium, but rarely needed                                         | `window` grows                        |
| S11 | Sound                  | 8 voices, only 1 sound effect at a time             | `VirtualSnesAudio` `SNES_VOICES`                                        | fixed                                                  | medium: allow several sound effects at once                              | the audio snapshot gets a field       |

Not switches: BGR555 colour depth, the planar tile format, the layer count and priorities of each BG
mode, the colour math rules, the 60/50 Hz frame rate.

Also, BG modes 2, 4, 5, 6, offset-per-tile, hi-res and interlace are not implemented at all yet.
Those are "features not built yet", not limits, and are not part of this plan.

HDMA has no limit on the channel count (the hardware has 8), so it is already looser than the
hardware. The hardware check mode can cover it.

## What a larger screen pulls along

"An NES screen three times as large" can mean two things:

- **The same content, shown three times larger**: this is only integer scaling on the web side and
  needs no engine change.
- **Three times the visible area, tiles still 8×8** (for example 768×720): the following must be
  relaxed together:
  - N1 screen size: the cap must rise to 768×720.
  - N5 scroll plane: it must be larger than the screen, so there is room to write the tiles about to
    come into view in advance. 768 wide needs a plane of 1024 or more, 720 high needs 960 or more.
  - N4 sprite coordinates: X and Y each need at least one more bit.
  - N3 and N2 sprite counts: with nine times the screen, 64 sprites look sparse, and 8 per line
    flickers easily.
  - N6 CHR tiles: with nine times the screen, more distinct tiles are needed too.

Performance matters as well: the renderer works pixel by pixel on the CPU, and 768×720 is about 2.4
times the work of 640×360. Measure before going further.

## Suggested first batch

Ordered by "high value, low cost, no format change":

1. **Hardware check mode** (principle 4): changes no behaviour, but first lets people see where the
   hardware is exceeded. Each limit relaxed later gives the check mode one more thing to report.
2. **A `limits` object and presets**: gather the existing `width`, `height` and `spriteLimit` into
   one object, keeping the old options as aliases.
3. **Raise the N1 / S1 screen size caps**: with the automatic links of N5, N4 and S4, NES first to
   768×720 and SNES first to 1024×512, then measure performance.
4. **N3 / S3 total sprites.**
5. **N11 / S11 several sound effects at once.**

N6, N7, S6 and S7 touch the tile or tilemap format. Design them separately once the items above are
done and they are known to be really needed.

## Open questions

- The public name: `limits`, `profile` or `hardware`?
- Which presets, and which items does each relax?
- Should the hardware check results also be assertable in tests, for example "this game must have no
  excess in strict mode"?
- Should these relaxations also apply to the 3D plan's profile, so the three consoles share one set
  of names?
