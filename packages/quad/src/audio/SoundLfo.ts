// A slot's low-frequency oscillator: a triangle that moves its pitch (vibrato) and its level
// (tremolo), from the moment the note begins. The hardware has other shapes too; this has
// only the triangle. Pure functions of time.

type SoundLfo = {
  rate: number; // 0..31: LFO_RATES
  pitch?: number; // 0..7: LFO_CENTS either way
  level?: number; // 0..7: LFO_DECIBELS down
};

// The hardware's speeds in hundredths of a hertz, its pitch depths in cents and level depths
// in decibels, from its manual.
const LFO_RATES: readonly number[] = [
  17, 19, 23, 27, 34, 39, 45, 55, 68, 78, 92, 110, 139, 160, 187, 227, 287, 331, 392, 479, 615, 718,
  860, 1080, 1440, 1720, 2150, 2870, 4310, 5740, 8610, 17230,
];
const LFO_CENTS: readonly number[] = [0, 7, 13.5, 27, 55, 112, 230, 494],
  LFO_DECIBELS: readonly number[] = [0, 0.4, 0.8, 1.5, 3, 6, 12, 24];

// Half a round in samples; the pitch depths as parts of 65536 of the speed; the level depths
// in the envelope's units.
const HALF = LFO_RATES.map((r) => Math.round(2205000 / r)),
  PITCH = [0, 266, 513, 1030, 2115, 4380, 9312, 21641],
  LEVEL = [0, 4, 8, 16, 32, 64, 128, 256];

// How many samples the pitch's triangle has put a slot ahead of one without it, t samples
// after it began. A triangle summed up over time is a row of parabolas, so this needs no
// running sum.
function vibrato(l: Required<SoundLfo> | null, t: number): number {
  if (!l?.pitch) return 0;
  const half = HALF[l.rate]!,
    x = t % (half * 2),
    y = x % half,
    sum = (y * (half - y)) / half;
  return ((x < half ? sum : -sum) * PITCH[l.pitch]!) / 65536;
}

// The attenuation that the level's triangle adds.
function tremolo(l: Required<SoundLfo> | null, t: number): number {
  if (!l?.level) return 0;
  const half = HALF[l.rate]!,
    x = t % (half * 2);
  return Math.trunc((LEVEL[l.level]! * (x < half ? x : half * 2 - x)) / half);
}

export { SoundLfo, LFO_CENTS, LFO_DECIBELS, LFO_RATES, tremolo, vibrato };
