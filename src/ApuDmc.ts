// The NES sound chip's delta modulation channel (DMC), as plain-data state and functions.
//
// It plays 1-bit delta samples from memory: each bit moves a 7-bit output level up or down
// by 2 (it stays inside 0..127). Sample memory is the 16 KiB the hardware reads samples from
// (the top of the CPU's address space); register 2 picks the start (address * 64 into it)
// and register 3 the length (length * 16 + 1 bytes). Reads past the end wrap to its start.
// Not modelled: the cycles its reads take from the CPU, and its interrupt.

type DmcState = {
  loop: boolean;
  rateIndex: number;
  wait: number;
  level: number;
  start: number;
  bytes: number;
  address: number;
  remaining: number;
  buffer: number;
  // Whether the one-byte sample buffer holds a byte.
  bufferFull: boolean;
  shift: number;
  bits: number;
  silence: boolean;
};

const DMC_MEMORY = 16384;

function newDmc(): DmcState {
  return {
    loop: false,
    rateIndex: 0,
    wait: 428,
    level: 0,
    start: 0,
    bytes: 1,
    address: 0,
    remaining: 0,
    buffer: 0,
    bufferFull: false,
    shift: 0,
    bits: 8,
    silence: true,
  };
}

function writeDmc(d: DmcState, reg: number, v: number): void {
  if (reg === 0) {
    d.loop = (v & 0x40) !== 0;
    d.rateIndex = v & 15;
  } else if (reg === 1) d.level = v & 0x7f;
  else if (reg === 2) d.start = v * 64;
  else d.bytes = v * 16 + 1;
}

// The status register's enable bit: starts the sample when it is not playing, or stops it.
function enableDmc(d: DmcState, on: boolean, memory: Uint8Array): void {
  if (!on) d.remaining = 0;
  else if (!d.remaining) restartDmc(d);
  fillDmc(d, memory);
}

function restartDmc(d: DmcState): void {
  d.address = d.start;
  d.remaining = d.bytes;
}

// The memory reader fills an empty sample buffer while bytes remain.
function fillDmc(d: DmcState, memory: Uint8Array): void {
  if (d.bufferFull || !d.remaining) return;
  d.buffer = memory[d.address] ?? 0;
  d.bufferFull = true;
  d.address = (d.address + 1) & (DMC_MEMORY - 1);
  if (--d.remaining === 0 && d.loop) restartDmc(d);
}

// One timer clock of the output unit.
function clockDmc(d: DmcState, rates: readonly number[], memory: Uint8Array): void {
  d.wait = rates[d.rateIndex]!;
  if (!d.silence) {
    if (d.shift & 1) {
      if (d.level <= 125) d.level += 2;
    } else if (d.level >= 2) d.level -= 2;
  }
  d.shift >>= 1;
  if (--d.bits > 0) return;
  d.bits = 8;
  d.silence = !d.bufferFull;
  if (d.bufferFull) {
    d.shift = d.buffer;
    d.bufferFull = false;
    fillDmc(d, memory);
  }
}

// Whether the sample is still playing (the status register's DMC bit).
const dmcActive = (d: DmcState): boolean => d.remaining > 0;

export { DmcState, DMC_MEMORY, newDmc, writeDmc, enableDmc, clockDmc, dmcActive };
