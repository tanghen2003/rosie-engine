// BRR, the SNES DSP's sample format: blocks of 9 bytes, a header and 16 four-bit samples.
//
// Header byte: bits 4-7 shift (0..12; 13..15 act as 12 with only the sign kept), bits 2-3
// the prediction filter, bit 1 loop, bit 0 end. Each nibble n (signed, -8..7) becomes
// (n << shift) >> 1, plus a prediction from the previous two samples p1, p2:
//   filter 0  none
//   filter 1  p1 * 15/16
//   filter 2  p1 * 61/32 - p2 * 15/16
//   filter 3  p1 * 115/64 - p2 * 13/16
// with the hardware's integer steps, then clamped to 16 bits and wrapped to 15 (the DSP
// keeps 15-bit samples; SnesDsp plays them doubled). Integer maths only, so decoding is the
// same on every machine. From public descriptions of the DSP, not checked against hardware.

const BRR_BLOCK_BYTES = 9;
const BRR_BLOCK_SAMPLES = 16;

type BrrHeader = { shift: number; filter: number; loop: boolean; end: boolean };

function brrHeader(byte: number): BrrHeader {
  return {
    shift: byte >> 4,
    filter: (byte >> 2) & 3,
    loop: (byte & 2) !== 0,
    end: (byte & 1) !== 0,
  };
}

// One 15-bit sample from a nibble value and the two before it.
function brrSample(n: number, shift: number, filter: number, p1: number, p2: number): number {
  let s = shift <= 12 ? (n << shift) >> 1 : n < 0 ? -2048 : 0;
  if (filter === 1) s += p1 + (-p1 >> 4);
  else if (filter === 2) s += (p1 << 1) + (-(p1 * 3) >> 5) - p2 + (p2 >> 4);
  else if (filter === 3) s += (p1 << 1) + (-(p1 * 13) >> 6) - p2 + ((p2 * 3) >> 4);
  s = s < -32768 ? -32768 : s > 32767 ? 32767 : s;
  return ((s & 0x7fff) ^ 0x4000) - 0x4000;
}

// Decodes the block at `at` (wrapping in 64 KiB) into out[outAt..outAt + 15] as 15-bit
// samples. `hist` holds the previous two samples [p1, p2] and is updated. Returns the
// header byte.
function decodeBrrBlock(
  src: ArrayLike<number>,
  at: number,
  hist: Int32Array,
  out: Int16Array,
  outAt: number,
): number {
  const h = src[at & 0xffff]!;
  const shift = h >> 4,
    filter = (h >> 2) & 3;
  let p1 = hist[0]!,
    p2 = hist[1]!;
  for (let i = 0; i < BRR_BLOCK_SAMPLES; i++) {
    const byte = src[(at + 1 + (i >> 1)) & 0xffff]!;
    const nib = i & 1 ? byte & 15 : byte >> 4;
    const s = brrSample(nib >= 8 ? nib - 16 : nib, shift, filter, p1, p2);
    out[outAt + i] = s;
    p2 = p1;
    p1 = s;
  }
  hist[0] = p1;
  hist[1] = p2;
  return h;
}

// A whole BRR stream (blocks until one with the end flag, or `maxBlocks`) as 16-bit PCM.
function decodeBrr(src: ArrayLike<number>, maxBlocks = Infinity): Int16Array {
  const blocks: Int16Array[] = [];
  const hist = new Int32Array(2);
  for (let b = 0, at = 0; b < maxBlocks && at + BRR_BLOCK_BYTES <= src.length; b++) {
    const out = new Int16Array(BRR_BLOCK_SAMPLES);
    const h = decodeBrrBlock(src, at, hist, out, 0);
    blocks.push(out.map((s) => s * 2));
    at += BRR_BLOCK_BYTES;
    if (h & 1) break;
  }
  const pcm = new Int16Array(blocks.length * BRR_BLOCK_SAMPLES);
  blocks.forEach((b, i) => pcm.set(b, i * BRR_BLOCK_SAMPLES));
  return pcm;
}

export {
  BRR_BLOCK_BYTES,
  BRR_BLOCK_SAMPLES,
  BrrHeader,
  brrHeader,
  brrSample,
  decodeBrrBlock,
  decodeBrr,
};
