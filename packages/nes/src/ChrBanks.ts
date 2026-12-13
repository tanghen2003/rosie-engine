// CHR bank switching: a cartridge with more pattern data (CHR ROM) than the PPU's 8 KiB,
// mapped into the pattern tables a bank at a time, as mapper boards do.
//
// Without it (the default) the PPU has 8 KiB of pattern memory, a cartridge with no mapper.
// With it, the 8 KiB pattern space is cut into slots of `bankSize` bytes (1, 2, 4 or 8 KiB),
// and each slot shows one bank of the ROM. ROSIE keeps `VirtualPpu.chr` as the mapped
// window: switching a bank copies that bank's bytes into it, so every renderer reads the
// pattern tables as before. Switching from a line on, as mappers with a scanline counter do,
// is a line write ({ target: 'chrBank' }, see PpuLineWrites).
// A ChrBanks belongs to one PPU: pass a new one to each (`chr` option of VirtualPpu or
// NesConsole); the PPU fills its window from it.
// The ROM is content, not state: snapshots hold the bank numbers and the ROM's FNV-32 hash
// (restore refuses another ROM), not its bytes. The ROM is read-only: writes to the pattern
// space throw.
import { fnv32 } from '@rosie-engine/core';

type ChrBankSize = 1024 | 2048 | 4096 | 8192;
type ChrRomOptions = { rom: Uint8Array; bankSize: ChrBankSize };
type ChrBanksSnapshot = { banks: number[]; romHash: string };

// The largest CHR ROM of common mapper boards.
const CHR_ROM_MAX = 256 * 1024;

class ChrBanks {
  readonly rom: Uint8Array;
  readonly bankSize: ChrBankSize;
  // The bank each slot shows.
  readonly banks: Uint16Array;
  readonly romHash: string;
  private attached = false;

  constructor(o: ChrRomOptions) {
    const size = o.bankSize;
    if (![1024, 2048, 4096, 8192].includes(size))
      throw new RangeError(`CHR bank size ${size}: must be 1024, 2048, 4096 or 8192`);
    const n = o.rom.length;
    if (n < 8192 || n > CHR_ROM_MAX || n % size)
      throw new RangeError(`CHR ROM of ${n} bytes: 8 KiB to 256 KiB, in whole banks of ${size}`);
    this.rom = Uint8Array.from(o.rom);
    this.bankSize = size;
    this.banks = Uint16Array.from({ length: 8192 / size }, (_, i) => i);
    this.romHash = fnv32(this.rom);
  }

  // Called by the PPU that takes it: fills its pattern window. A second PPU is refused.
  attach(window: Uint8Array): void {
    if (this.attached) throw new RangeError('this ChrBanks already belongs to a PPU');
    this.attached = true;
    this.fill(window);
  }

  get bankCount(): number {
    return this.rom.length / this.bankSize;
  }

  // Throws unless slot and bank exist.
  check(slot: number, bank: number): void {
    if (!Number.isInteger(slot) || slot < 0 || slot >= this.banks.length)
      throw new RangeError(`CHR slot ${slot}: must be 0..${this.banks.length - 1}`);
    if (!Number.isInteger(bank) || bank < 0 || bank >= this.bankCount)
      throw new RangeError(`CHR bank ${bank}: must be 0..${this.bankCount - 1}`);
  }

  // Copies bank `bank` into slot `slot` of an 8 KiB pattern window.
  copy(slot: number, bank: number, window: Uint8Array): void {
    const size = this.bankSize;
    window.set(this.rom.subarray(bank * size, bank * size + size), slot * size);
  }

  // Maps `bank` into `slot` and copies it into the PPU's pattern window.
  map(slot: number, bank: number, window: Uint8Array): void {
    this.check(slot, bank);
    this.banks[slot] = bank;
    this.copy(slot, bank, window);
  }

  // Fills the whole window from the current banks.
  fill(window: Uint8Array): void {
    this.banks.forEach((bank, slot) => this.copy(slot, bank, window));
  }

  snapshot(): ChrBanksSnapshot {
    return { banks: Array.from(this.banks), romHash: this.romHash };
  }

  // Throws unless `s` is a snapshot of these banks (the same ROM, slots and banks it has).
  checkSnapshot(s: ChrBanksSnapshot): void {
    if (s.romHash !== this.romHash) throw new RangeError('PPU snapshot is for another CHR ROM');
    if (s.banks.length !== this.banks.length) throw new RangeError('invalid PPU snapshot');
    s.banks.forEach((bank, slot) => this.check(slot, bank));
  }

  restore(s: ChrBanksSnapshot, window: Uint8Array): void {
    this.checkSnapshot(s);
    this.banks.set(s.banks);
    this.fill(window);
  }
}

export { ChrBankSize, ChrRomOptions, ChrBanksSnapshot, CHR_ROM_MAX, ChrBanks };
