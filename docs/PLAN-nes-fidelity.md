# Plan: bring `packages/nes` closer to the NES

Status (2026-12-13): F1–F5 done (branches `nes-fidelity-f1` to `f5`, in the order F1, F2, F3,
F5, F4). F5's playback side uses the `PcmSource` shared by all three consoles (`NesApuPcm
implements PcmSource`, branch `nes-fidelity-f5c`). F5c is done: Firefly Night's synthesised
sound switch (`PcmStreamSink`) and `demo-media --wav`. The open questions are settled as
recommended: a palette line write draws no black line; CHR banks start as any equal-sized
banks. How F4 works: `VirtualPpu.chr` stays "the 8 KiB window mapped in now", and a bank
switch copies that block in, so the renderer's hot loop does not change at all. Bundle (branch
`nes-fidelity-size`): overflow is computed only when the game calls `nesSpriteOverflow(ppu)`,
and line writes need the PPU option `lineWrites: NES_LINE_WRITES`, so games that do not use
them do not bundle that code; `build:game` 97.4 → 94.5 kB (main 92.8).

Related plans: `PLAN-limits.md` (optional hardware limits, the default equal to the hardware),
`PLAN-nes-limits-demo.md` (Firefly Night, which shows the limits), `PLAN-render2d.md` (render2d's
NES translation must match `PpuRenderer` pixel for pixel). SNES and poly each have a plan of the
same kind.

## Background: where things stand

ROSIE models a console's "rules and limits", not its CPU. The state of `packages/nes`:

| Part          | Done                                                                                                                                                                                                                                | Not done                                                                                                                | Rough share   |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------- |
| Picture (PPU) | 14-bit address space, mirroring, the palette mirror at 0x3F10, 16×16 attributes, 8 sprites per line (in OAM order), OAM Y+1, 8×16 sprites, sprite-0 hit, scroll split; `PpuRenderer` is the pixel reference                         | sprite overflow flag (and its hardware bug), colour emphasis, greyscale, register changes mid-frame (only scroll split) | 85%           |
| Timing        | `NesFrameClock` frame count, `NES_NTSC_CPU_CYCLES_PER_FRAME`, core's `CycleBudget` (estimated slowdown)                                                                                                                             | CPU, cycles, mapper / banks                                                                                             | none          |
| Sound (APU)   | `VirtualApu`: one music track (frame position), one sound effect (`SoundArbiter`), the channel mask the effect takes; `AudioSync` sends it to an `AudioSink`; on the web, `ChipAudioSink` is a Web Audio approximation of the sound | waveform synthesis for pulse / triangle / noise / DPCM                                                                  | command model |

The top of `PpuRenderer.ts` says: "Not modelled: overflow flag, emphasis/greyscale, mid-scanline
changes." The README's NES section has the same sentence.

## Goals and non-goals

Goals:

- Fill in the parts of the "Not done" column above that **can be done right without CPU
  emulation**: the overflow flag, emphasis / greyscale, register changes at the start of each
  line, CHR bank switching, APU waveform synthesis.
- Each item keeps ROSIE's guarantees: determinism, snapshots that save and restore, identical
  replay, testable in Node with hashes.
- Each item can be written as "this hardware rule, ROSIE does it this way, this test locks it",
  so the README's "modelled / not modelled" table can move forward.

Non-goals (see "Out of scope"):

- 6502 CPU emulation, a cycle-accurate PPU (per-dot fetches), PRG banks.
- "Mid-frame" changes at any pixel position (mid-scanline); only at the start of a line.
- Replacing the current command-based sound model. `VirtualApu`, `AudioSync` and
  `ChipAudioSink` stay as they are; the synthesiser is another kind of playback side.

## Principles

1. **The default does not change.** For a game that uses none of the new features, `NesConsole`'s
   snapshot (and its JSON and hash), the golden tapes and render2d's pixel tests do not change
   by a single byte. The approach follows the precedent of `width` / `oamXHigh`: new fields are
   optional and are written to the snapshot only when they are not the default; an old snapshot
   reads in as the default.
2. **`PpuRenderer` is still the reference.** A new picture rule goes into `PpuRenderer` first,
   and render2d's `drawNesTo` follows it to the same pixels (the `render2d-nes` random-state
   test gains the new fields). `stageToNes` does not set the new fields, so the STRICT guarantee
   is not affected.
3. **Hardware behaviour is the default; simplifications are stated.** For example, the overflow
   flag follows the hardware bug by default; what cannot be done (mid-scanline) is written in
   the module's header comment and in the README.
4. **Read-only results do not go into the snapshot.** Like `sprite0Hit`, the overflow flag is a
   result of rendering, not state.
5. **Sound synthesis is on the playback side.** The game state is still only `VirtualApu`'s
   command state; the synthesiser is a pure function from "command state → PCM", the sim does
   not read it, so the game hash is not affected.

## Phases

| Phase | Content                                                                              | Rough estimate | Depends on              |
| ----- | ------------------------------------------------------------------------------------ | -------------- | ----------------------- |
| F1    | Sprite overflow flag, with the hardware bug                                          | 1–2 days       | —                       |
| F2    | Greyscale and colour emphasis (whole frame)                                          | 2–3 days       | —                       |
| F3    | Register changes at the start of a line (`lineWrites`), no mid-scanline              | 4–5 days       | F2                      |
| F4    | CHR bank switching (cartridge setting), switchable per line                          | 1 week         | F3 (per-line switching) |
| F5    | Optional APU waveform synthesis (pulse, triangle, noise, DPCM) and PCM playback side | 3 weeks        | —                       |

F1–F3 together take about 2 weeks and bring the picture from about 85% to about 95% (what is
left is cycle-level behaviour). F5 has nothing to do with the picture and can run in parallel
after F1. All of it is about 6–7 weeks.

### F1: Sprite overflow flag (1–2 days)

**Hardware behaviour.** When the hardware evaluates sprites for a line, after it has found 8 it
should only check the Y of each later sprite, but its implementation has a bug: when a sprite is
not in range it increments both the sprite number n and the byte position m (m cycles through
0..3), so the "Y" it reads next is really the tile, the attributes or X. As a result the flag
sometimes stays off when it should be on (false negative) and sometimes turns on when it should
not (false positive). The flag only goes from 0 to 1 within a frame and is cleared before the
next frame starts; with the picture off (background and sprites both off) there is no
evaluation.

**Decision: follow the hardware bug, and also provide the "correct" version.** Reasons:

- It is a calculation determined purely by OAM, with no timing, so it can match the hardware
  exactly at very little cost.
- "The default equals the hardware" is the principle of the whole engine; people who port or
  study real games need the buggy one.
- Games that want a clean signal ("did this frame drop sprites") use the correct version;
  `droppedSprites` already has the count, and the correct version only adds the first line.

**What changes.**

- New module `NesSpriteEval.ts`:
  ```ts
  type SpriteOverflowModel = 'hardware' | 'ideal';
  // The first screen line where the flag goes to 1, or null. Pure; reads only OAM, control, mask.
  function nesSpriteOverflow(
    ppu: VirtualPpu,
    model: SpriteOverflowModel = 'hardware',
  ): number | null;
  ```
  Algorithm (hardware): for each line, first find 8 sprites in range in OAM order; then with
  `m = 0`, read `oam[n * 4 + m]` as Y each time; if it is in range set the flag, if not do
  `n++`, `m = (m + 1) & 3`.
- ~~`PpuRenderer.spriteOverflow`, `NesConsole.spriteOverflow`~~: instead the game calls
  `nesSpriteOverflow(ppu)` itself after rendering (the result is the same, as it only looks at
  the PPU state); the renderer does not compute it, so games that do not read the flag do not
  bundle this code.
- The check always uses the hardware's 8, whatever `spriteLimit` is: with the per-line count
  relaxed, the flag still reports "on real hardware this would overflow here", in line with
  principle 4 (hardware check) of `PLAN-limits.md`.
- Large screens (a ROSIE extension): when m = 0 use the 9-bit Y (`oamYHigh`); when reading
  other bytes use only 8 bits. This is written in a comment.
- Update the "Not modelled" line at the top of `PpuRenderer.ts` and in the README.

**The default does not change.** A new read-only property, not in the snapshot, no pixel
changes.

**Tests** (a new section in `hardware-features.test.mjs`):

- 9 sprites on the same line, the 9th with a correct Y: both models report that line.
- A hand-built false negative: the 9th sprite is in range, but the byte the bug reads is not →
  hardware gives null, ideal gives a value.
- False positive: only 8 are in range, but the tile byte of a later sprite happens to fall in
  range → hardware gives a value, ideal gives null.
- 8×16 mode, picture fully off (null), only the background off (still evaluated).
- `PpuRenderer` and `drawNesTo` give the same value (200 sets of random OAM).

### F2: Greyscale and colour emphasis (2–3 days)

**Hardware behaviour.** Bit 0 of `$2001` (PPUMASK) is greyscale: the output colour index is
masked with `& 0x30`, leaving only the grey column. Bits 5–7 are emphasis (NTSC: red, green,
blue; PAL swaps red and green): each set bit darkens the other colours, and it affects the whole
picture, including the background colour.

**What changes.**

- `PpuMask` gains two optional fields:
  ```ts
  type PpuMask = {
    showBackground: boolean;
    showSprites: boolean;
    backgroundLeft: boolean;
    spritesLeft: boolean;
    greyscale?: boolean; // default false
    emphasis?: number; // 0..7, bit 0 red, bit 1 green, bit 2 blue (NTSC order), default 0
  };
  ```
- `PpuRenderer`: greyscale applies `& 0x30` before the `lut` lookup; `lut` is computed once per
  frame (after F3, recomputed only when the mask changes; it has only 32 entries). `indices`
  outputs the 6-bit index after greyscale; emphasis does not go into `indices` (it is a
  separate 3-bit value, noted in a comment).
- System palette: `NesConsole` now takes 64 colours; it changes to accept 64 or 512 colours.
  - 512 colours: in the layout of many measured `.pal` files (8 emphasis sets × 64), used
    exactly as given.
  - 64 colours: the other 7 sets are derived with an integer formula: the channels that are not
    emphasised are multiplied by `EMPHASIS_ATTENUATION` (for example `v * 209 >> 8`, about
    0.816). This is an approximation, and says so.
  - The derived 512-colour table is computed once at construction, not in the render loop.
- render2d (`NesStageDraw`): the palette cache key gains emphasis and greyscale; a whole-frame
  setting just swaps in another set of colours.
- `PaletteSetup` gains a `withEmphasis(system64)` helper that returns 512 colours.

**The default does not change.** The `mask` in `VirtualPpu.snapshot()` writes only the original
four fields; `greyscale` / `emphasis` are written only when they are not the default. On
`restore`, an old snapshot lacks these two fields, so they must be set back to false / 0
explicitly (the current `Object.assign` does not clear them; this has to change).

**Tests:**

- Every emphasis value (0..7) times 64 colours: check the lookup against a synthetic 512-colour
  palette; the 64-colour derivation formula has fixed numeric tests.
- Greyscale: index 0x16 → 0x10, 0x2A → 0x20, and the background colour is affected too;
  `indices` and RGBA agree.
- New test: the snapshot JSON of a default `NesConsole` equals a fixed fnv32 (this locks
  principle 1; every later phase relies on it).
- The `render2d-nes` random-state test gains random greyscale / emphasis, same pixels.
- All golden tapes unchanged.

### F3: Register changes at the start of a line (4–5 days)

**Problem.** Real hardware can write PPU registers partway down the picture. Today there is only
one kind, the scroll split (`setScrollSplits`), and it is "from a given line on". `PpuRenderer`
states that mid-scanline is not done.

**Decision: only "from the start of a given line", not any pixel in the middle of a line.**
Reasons:

- The splits in real games are almost all written in HBlank (sprite-0 waits, the mapper's
  scanline IRQ) and take effect from the next line. That is the same thing as "from the start
  of a line" and needs no cycles.
- On the hardware, an X scroll write only takes effect at dot 257 of the next line anyway, and
  background tiles have a fetch delay of two tiles. Getting the middle of a line right would need
  a per-dot fetch model, which amounts to cycle emulation and does not fit ROSIE's position.
- Writes in the middle of a line on real hardware are mostly "effects that happen to work" or
  "avoided for stability", and rarely part of a game's design.
- SNES already has `setHdma` with the same shape (per-line register writes, plain data, in the
  snapshot); NES copies the shape, so both consoles are used the same way.

**What changes.** New module `PpuLineWrites.ts` (`VirtualPpu.ts` is already 394 lines, so this
does not go in there):

```ts
type PpuLineWrite =
  | { line: number; target: 'mask'; mask: Partial<PpuMask> }          // includes greyscale, emphasis
  | { line: number; target: 'control'; backgroundTable?: 0 | 1; spriteTable?: 0 | 1 }
  | { line: number; target: 'palette'; index: number; value: number }   // see "Open questions"
  | { line: number; target: 'chrBank'; slot: number; bank: number };    // only from F4
ppu.setLineWrites(writes: readonly PpuLineWrite[]): void;  // line 1..height-1, not decreasing; needs the PPU option lineWrites: NES_LINE_WRITES
ppu.lineWrites: readonly PpuLineWrite[];
ppu.stateAt(line)  // the mask / control / palette in effect on that line, shared by both renderers
```

- Scroll does not go in here: `setScrollSplits` stays and is the only way to set scroll, so the
  two sources cannot fight.
- `spriteHeight` cannot change per line (on the hardware, switching 8×16 partway makes
  evaluation and fetches disagree, and in practice no game does it).
- A write takes effect for the **whole** of its line, the same for background and sprites. (On
  the hardware, sprite patterns are fetched in the previous line's HBlank, one line earlier;
  this difference is written in a comment. The meaning of `lineWrites` is "the state seen on the
  screen from this line on".)
- `PpuRenderer`: at the start of each line it applies the writes up to that line; `lut` is
  recomputed only when the mask / palette changes. The loop structure does not change (per line,
  not per pixel).
- render2d: `drawNesTo` already splits scroll into bands, or uses one tilemap per per-line
  effect; mask and palette changes use render2d's existing `paletteLines`; a pattern table change
  becomes a new band. Combinations that bands cannot express need a per-line fallback path with
  the same pixels.

**The default does not change.** The snapshot writes `lineWrites` only when it is not empty
(`scrollSplits` always writes an empty array; the new field does not copy it).

**Tests:**

- The meaning of each target: greyscale on from line 100, lines 0..99 unchanged, changed from
  line 100 on; control switches the pattern table; palette changes a colour from a given line.
- Validation: decreasing line numbers, out of range, and `chrBank` without the F4 setting all
  throw `RangeError`.
- Snapshot / restore round trips are equal; an old snapshot without the field = no writes.
- The `render2d-nes` random state gains 0–6 random line writes, same pixels.
- Firefly Night or a synthetic scene: switching the pattern table below a status bar split (a
  common use in real games).

### F4: CHR bank switching (1 week)

**Relation to `PLAN-limits.md`.** That plan lists N6 (CHR tile count) as "high cost", and the
cheap approach it recommends is to imitate a mapper's bank switching. This phase is that
approach. It does not count as "relaxing", though:

- The default (not set) = a cartridge with no mapper: 8 KiB of pattern memory, as today.
- Turning banks on is like "choosing a cartridge board". Real boards do exactly this, so it is
  an option that **follows the hardware**, not one that goes beyond it.
- The board's own limits (total CHR, bank size, switching only between lines) are what count as
  "limits" in the limits sense: real boards' values are the ceilings; values beyond them count as
  relaxing and are reported by the "Hardware checks".

PRG banks do not apply: ROSIE has no CPU, the game program is JS, and there is no "program ROM"
to switch.

**What changes.**

```ts
new NesConsole(palette, 'vertical', {
  chr: { rom: Uint8Array, bankSize: 1024 | 2048 | 4096 | 8192 },  // rom length is a multiple of bankSize, at most 256 KiB
});
ppu.setChrBank(slot, bank);   // slot 0..(8192 / bankSize - 1)
ppu.chrBanks: Uint16Array;    // the current bank of each slot
```

- The renderer does not change the shape of its hot loop: each line computes an 8-entry
  `bankBase` (one entry per 1 KiB), and fetching tile data uses
  `base = bankBase[addr >> 10] + (addr & 1023)`, once per tile row, not per pixel. With no banks,
  `bankBase` is the identity and the pixels are the same as today.
- `write()` to 0x0000–0x1FFF: throws when there is a CHR ROM (ROM is read-only), and works as
  before when there is not.
- Per-line switching uses F3's `{ target: 'chrBank' }`, matching MMC3's bank switching on the
  scanline IRQ (large portraits, a status bar with a different font).
- **The snapshot does not store the ROM itself.** The ROM is content, not state; the snapshot
  stores only `chrBanks` and the ROM's fnv32, and restore throws when the hash differs. That way
  the rewind buffer does not grow because of a 128 KiB ROM.
- `PpuDebugViews`' pattern table view shows the banks mapped in now.
- N6 in `PLAN-limits.md` changes to "see `PLAN-nes-fidelity.md` F4".

**The default does not change.** Without the `chr` option there is no `chrBanks` field, and the
snapshot is as before.

**Tests:**

- A synthetic ROM (each bank filled with different tiles): for each bank size, `read()` and the
  picture are correct after switching.
- Per-line switching: one set of tiles in the top half, another in the bottom half.
- The snapshot does not contain the ROM; restore throws when the ROM hash differs; old snapshots
  read as before.
- The `render2d-nes` random state gains bank settings.
- The size of `build:game` (about 92.5 KB) may grow by no more than 1–2 KB.

### F5: Optional APU waveform synthesis (3 weeks)

**Position.** It does not replace the command model. Games still call `apu.playMusic` and
`playSfx`; `VirtualApu`'s state and snapshot gain not a single field. What is added is a
playback side: it turns the "command state" into PCM, synthesised by the 2A03's rules. The
existing `ChipAudioSink` (a Web Audio approximation of the sound) stays, and each game chooses.

**Data format (content).** Music and sound effects are "register writes per frame": real NES
music drivers also write the registers once per NMI (once per frame), so frame precision is the
hardware's precision.

```ts
type ApuRegisterWrite = {
  frame: number;
  channel: AudioChannel | 'status' | 'frameCounter';
  reg: 0 | 1 | 2 | 3;
  value: number;
};
type NesApuScore = { frames: number; loop?: number; writes: readonly ApuRegisterWrite[] };
type NesApuBank = {
  songs: Record<string, NesApuScore>;
  sfx: Record<string, NesApuScore>; // writes only the channels in its mask
  dmcSamples?: Record<string, Uint8Array>; // 1-bit delta data
};
```

It uses channel names and register numbers, not address constants (no ROM-style addresses in
`packages/`). There is also `scoreFromNotes()`: it turns hand-written notes (pitch, length,
volume, duty) into register writes, with pitch to timer period through an integer lookup table.

**The synthesiser (`@rosie-engine/nes/apu`, a new entry point).** Split into a few small
modules, each under 500 lines:

- `ApuPulse`: timer, 8-step duty sequence, envelope, sweep (including the mute when period < 8
  or the target > 0x7FF, and pulse 1's one's complement difference), length counter.
- `ApuTriangle`: 32-step sequence, linear counter, length counter.
- `ApuNoise`: 15-bit LFSR (mode 0 uses bit 1, mode 1 uses bit 6), period table, envelope.
- `ApuDmc`: sample reading, 7-bit delta counter, rate table, loop; no DMA cycle stealing and no
  IRQ.
- `ApuFrameCounter`: the quarter / half frame clocks of the 4-step / 5-step modes.
- `ApuMixer`: the hardware's non-linear mix, through integer lookup tables (`pulse_table` with 31
  entries, `tnd_table` with 203 entries, precomputed as constants); optional 90 Hz / 440 Hz
  high-pass and 14 kHz low-pass filters, as first-order IIRs with fixed-point coefficients.
- `NesApuSynth`:
  ```ts
  const synth = new NesApuSynth(bank, { sampleRate: 48000, region: 'ntsc' });
  synth.frame(state: AudioCommandState): Int16Array  // this frame's samples
  synth.renderMusic(track, fromFrame, frames, mutedMask): Int16Array
  synth.renderSfx(id, fromFrame, frames): Int16Array
  ```
  `frame()` takes exactly the `AudioCommandState` that `AudioSync` uses (`VirtualApu` already
  fits it). When the music changes track or the position jumps (restore, seek), the synthesiser
  reruns from the nearest keyframe (a copy of the channel state every 256 frames) to the target
  position, so the sound is the same after a rewind too.

**Determinism.** All integers: timers count in CPU cycles, the cycles per sample accumulate as a
fraction (NTSC 1789773 Hz / 48000), and the samples per frame also accumulate as integers, so
nothing drifts. No functions of the `Math.sin` kind; the modules are inside the lint scope of
`DETERMINISM_RULES`. The same score over the same frames gives exactly the same PCM on any
machine.

**Sound effects and the mask.** The meaning of `VirtualApu.mutedChannels` does not change: the
channels a sound effect takes are muted on the music side, and the effect's score plays on those
channels. This is exactly what real NES sound drivers do, so the "only one sound effect at a
time" limit (`PLAN-limits.md` N11) still holds.

**Playback side (web).** `packages/web` depends only on core, so:

- web adds `PcmAudioSink implements AudioSink`, which takes a structural `PcmSource` interface
  (`renderMusic`, `renderSfx`: the two methods above) and plays through an `AudioWorklet`
  (falling back to scheduling `AudioBufferSourceNode` chunks when there is none). web does not
  import nes.
- It is driven by `AudioSync` as before: converting seconds back to frames happens only on the
  playback side and does not affect game state.
- Offline uses (tests, `scripts/demo-media.mjs` producing demos with sound) call
  `synth.frame()` directly, exact frame by frame.

**The default does not change.** Games that do not import `@rosie-engine/nes/apu` do not change
at all, and neither does their bundle (a new entry point, added as CLAUDE.md says to
`package.json` `exports`, to `entries` in `clean-source`, and to `ENTRIES` and `EXPERIMENTAL` in
`api-report.mjs`).

**Tests** (the new `tests/synthetic/nes-apu-synth.test.mjs`, all data synthetic):

- Each channel: pulse frequency = CPU / (16 × (t + 1)), counting the sample period; duty
  sequences; sweep mute conditions; the triangle's 32 steps; the first 64 LFSR values of both
  noise modes; the DMC delta limits (stuck at 0 and 127); the length counter table; envelope
  loop / constant.
- Frame counter: the clock positions of the 4-step and 5-step modes.
- Mixer tables: the integer outputs for a few known inputs.
- **Seek equivalence**: the tail of playing from 0 to N = seeking to N−k and playing k frames,
  byte for byte (including across keyframes).
- `mutedChannels`: during a sound effect, those music channels are 0.
- Total samples per frame: after 60 frames the error is 0.
- The PCM fnv32 of a few synthetic scores locked (audio goldens; the same across Node versions,
  since it is integers only).
- web: `PcmAudioSink` scheduling tested with a fake AudioContext, like the `ChipAudioSink` tests.

**Done in three parts:**

Changes made during implementation:

- The DMC data now follows the hardware's `dmcMemory` (up to 16 KiB of sample memory), with
  registers 2 and 3 choosing the start and length, and no separate name lookup table.
- Time is locked to the video frame: each frame has a fixed `samplesPerFrame` samples (800 by
  default, 48000 Hz at a nominal 60 fps), and each sample is the average output over that span
  of CPU cycles. That way the sample count at each position is fixed, and seeking and
  frame-by-frame playback always line up.
- The high-pass and low-pass filters are not in the synthesiser: the output is the chip's raw
  value (0..32767), the playback side removes the DC offset (Web Audio's BiquadFilter), and the
  synthesiser stays a pure function.
- Music and sound effects each use their own chip, and are added after mixing; the non-linear
  mix is only within each chip, which is an approximation.
- The playback side uses the PCM interface shared by all three consoles (core's `PcmSource`,
  web's `PcmStreamSink`) instead of a separate `PcmAudioSink`. On the nes side this is
  `NesApuPcm`: it wraps `NesApuSynth` as a stream (play cursor, integer DC blocker), and changes
  to the muted channels take effect from the next frame.

- F5a (1.5 weeks): the five channels, frame counter, mixer, `NesApuSynth.frame()`, tests.
- F5b (1 week): `scoreFromNotes`, keyframe seek, web's `PcmAudioSink`.
- F5c (2–3 days): a "synthesised sound" switch in Firefly Night (the game tapes do not change,
  since sound is not in the sim), a README section, `demo-media` able to output a WAV clip.

## Priorities and reasons

1. **F1 overflow.** The smallest, read-only, zero risk; it crosses one item straight off the
   README's "not modelled" list, and "following the bug" is a good example of what ROSIE is for.
2. **F2 emphasis / greyscale.** Small, and it establishes the practice "new mask fields do not go
   into the default snapshot" and the test that locks the default snapshot, which F3 and F4 both
   rely on.
3. **F3 line writes.** It folds the whole class of "mid-frame changes" into one shape, the same
   as SNES `setHdma`, which answers the mid-scanline question; F4's per-line bank switching
   needs it too.
4. **F5 APU synthesis.** The largest, but the one you can hear: the most visible result. It is
   fully separate from the picture and can start in parallel after F1 (the files do not
   overlap). It comes after F3 only to do one thing at a time.
5. **F4 CHR bank.** No current game needs it right away (no game uses all 512 tiles);
   `PLAN-limits.md` also says to do N6 when it is really needed. Do it when a game wants large
   portraits or many fonts, or after F3 as a demonstration of F3.

## Out of scope

- **6502 CPU emulation**, including cycle counting, NMI timing, the `$2002` read race, open bus.
  ROSIE's games are JS step functions, and time is estimated with `CycleBudget`.
- **PRG banks and the program side of mappers** (PRG switching, the mapper IRQ counter itself).
  The "effects" of mapper IRQs are expressed by scroll splits and F3's line writes.
- **Mid-scanline**: register writes at any pixel position, the side effects of writing scroll
  through `$2006`, misalignment caused by the background fetch delay.
- **PPU details**: OAM decay and OAM corruption caused by OAMADDR, the `$2007` read buffer,
  "showing the colour v points at when the picture is off", power-on warm-up time.
- **The timing side of the APU**: DMC DMA cycle stealing, DMC IRQ, frame counter IRQ, cycle
  jitter on register writes (the `$4017` write delay).
- **Expansion audio** (VRC6, MMC5, N163, FDS): see "Open questions".
- **NTSC analogue picture** (composite colour artefacts, dot crawl): this is post-processing on
  the playback side, not a PPU rule, and is not in the engine.

## Hardware checks (relation to principle 4 of `PLAN-limits.md`)

That plan's "hardware check mode" is not built yet. Each phase of this plan produces items that
can be reported; they plug into the check mode once it exists, and are not built separately
here:

- F1: the overflow flag itself is the report "this line would overflow on real hardware".
- F3: palette line writes (real hardware has to turn the picture off to write them; see "Open
  questions").
- F4: total CHR or bank size beyond real boards.

## Risks

- **The default snapshot changes by accident.** For example, copying `mask` with a spread adds
  `greyscale: false` and changes every game's hash. Remedy: write F2's "fixed hash for the
  default snapshot" test first, and every later phase must pass it; no golden tape is
  re-recorded.
- **render2d cannot keep up.** Per-line mask / palette / bank changes mean `drawNesTo` has to
  split bands or take the per-line path, which may be slower. Remedy: first get the same pixels,
  then measure; `StageGl` already has `paletteLines` for per-line palettes.
- **File length.** `VirtualPpu.ts` (394 lines) plus line writes and banks would go over 500.
  Remedy: `PpuLineWrites.ts` and `ChrBanks.ts` each get their own file, and `VirtualPpu` only
  holds them.
- **Emphasis colours are approximate.** A 512-colour table derived from 64 colours is not
  measured. Remedy: state that it is approximate, and accept a 512-colour table for those who
  want accuracy.
- **Synthesiser performance in the browser.** 1.79M timer steps a second is too many. Remedy: the
  timer does not step per cycle, but computes "how many cycles until the next event" and jumps
  there; the AudioWorklet synthesises in chunks; measure first.
- **Seek cost for long tracks.** Rerunning from the start may take tens of milliseconds. Remedy:
  a keyframe every 256 frames (the channel state is small).
- **Not enough authoring tools.** Register-level scores are hard to write by hand. Remedy: F5b's
  `scoreFromNotes`; importing from external trackers is listed in "Open questions".

## Open questions

- `palette` line writes: draw a line of the background colour on that line as real hardware does
  (because the picture has to be off to write), or draw nothing, treat it as a ROSIE relaxation
  and have the hardware check report it? Recommendation: draw nothing by default, and have the
  hardware check report it.
- PAL emphasis swaps red and green: `NesConsole` does not know its region today. Should it gain
  `region: 'ntsc' | 'pal'`, used by both `NesFrameClock` and the synthesiser?
- Should F5's scores support external tracker formats (for example FamiTracker's text export)?
  That is a tool, not the engine; the recommendation is to put it in `scripts/` or another
  package.
- Expansion audio (VRC6 and others): real cartridges do use it, but like F4 it counts as
  "choosing a board"; revisit once F5 is stable and a game needs it.
- Should F4's bank switching allow only "real board combinations" (for example MMC3's
  2+2+1+1+1+1 KiB), or any `bankSize`? Recommendation: first do any equal-sized banks, and leave
  real combinations to the hardware check.
- Should the overflow `'hardware'` / `'ideal'` also appear on the `DebugOverlay` (Firefly Night's
  hardware panel)?
