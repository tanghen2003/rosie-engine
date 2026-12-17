// Constant tables of the NES sound chip (2A03), from the hardware's documented behaviour.
//
// Periods are in CPU cycles. The mixer tables are the chip's non-linear mix,
//   pulse = 95.52 / (8128 / (p1 + p2) + 100)
//   tnd   = 163.67 / (24329 / (3 * triangle + 2 * noise + dmc) + 100)
// scaled so their sum fits 0..32767, computed once with + - * / only (exact in IEEE
// doubles, so the same on every machine) and rounded to integers.

type ApuRegion = 'ntsc' | 'pal';

// Length counter values, indexed by the top five bits of a channel's last register.
const LENGTH_TABLE = [
  10, 254, 20, 2, 40, 4, 80, 6, 160, 8, 60, 10, 14, 12, 26, 14, 12, 16, 24, 18, 48, 20, 96, 22, 192,
  24, 72, 26, 16, 28, 32, 30,
];

// Pulse duty sequences (12.5%, 25%, 50%, 25% negated), read as the sequencer counts down.
const DUTY_TABLE = [
  [0, 1, 0, 0, 0, 0, 0, 0],
  [0, 1, 1, 0, 0, 0, 0, 0],
  [0, 1, 1, 1, 1, 0, 0, 0],
  [1, 0, 0, 1, 1, 1, 1, 1],
];

// The triangle's 32-step sequence.
const TRIANGLE_TABLE = [
  15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
  13, 14, 15,
];

const NOISE_PERIODS: Record<ApuRegion, readonly number[]> = {
  ntsc: [4, 8, 16, 32, 64, 96, 128, 160, 202, 254, 380, 508, 762, 1016, 2034, 4068],
  pal: [4, 8, 14, 30, 60, 88, 118, 148, 188, 236, 354, 472, 708, 944, 1890, 3778],
};

const DMC_RATES: Record<ApuRegion, readonly number[]> = {
  ntsc: [428, 380, 340, 320, 286, 254, 226, 214, 190, 160, 142, 128, 106, 84, 72, 54],
  pal: [398, 354, 316, 298, 276, 236, 210, 198, 176, 148, 132, 118, 98, 78, 66, 50],
};

// CPU clock and CPU cycles per video frame, doubled (NTSC frames are 29780.5 cycles).
const CPU_HZ: Record<ApuRegion, number> = { ntsc: 1789773, pal: 1662607 };
const FRAME_CYCLES_X2: Record<ApuRegion, number> = { ntsc: 59561, pal: 66495 };

// Frame counter steps (CPU cycles after a reset) and the sequence length, per mode.
// Every step clocks envelopes and the triangle's linear counter (a quarter frame); the
// steps in HALF_STEPS also clock length counters and sweeps (a half frame).
const FRAME_STEPS = { 4: [7457, 14913, 22371, 29829], 5: [7457, 14913, 22371, 37281] };
const FRAME_LENGTH = { 4: 29830, 5: 37282 };
const HALF_STEPS = [1, 3];

const MIX_SCALE = 32767 / (95.52 / (8128 / 30 + 100) + 163.67 / (24329 / 202 + 100));
const PULSE_MIX = Array.from({ length: 31 }, (_, n) =>
  n ? Math.round((MIX_SCALE * 95.52) / (8128 / n + 100)) : 0,
);
const TND_MIX = Array.from({ length: 203 }, (_, n) =>
  n ? Math.round((MIX_SCALE * 163.67) / (24329 / n + 100)) : 0,
);

export {
  ApuRegion,
  LENGTH_TABLE,
  DUTY_TABLE,
  TRIANGLE_TABLE,
  NOISE_PERIODS,
  DMC_RATES,
  CPU_HZ,
  FRAME_CYCLES_X2,
  FRAME_STEPS,
  FRAME_LENGTH,
  HALF_STEPS,
  PULSE_MIX,
  TND_MIX,
};
