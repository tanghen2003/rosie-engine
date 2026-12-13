#!/usr/bin/env node
// rosie-brr: converts a WAV file to BRR, the SNES DSP's sample format (see SnesBrrEncode.ts).
//
//   rosie-brr in.wav out.brr                    keeps the WAV's rate
//   rosie-brr in.wav out.brr --rate 16000       resamples first (linear)
//   rosie-brr in.wav out.brr --loop 1024        loops back to sample 1024 (a multiple of 16;
//                                               the loop is repeated to end on a block)
//
// Prints the size, the loop block for SnesInstrument.loopBlock, the root pitch that plays
// the sample at its own rate, and how far the decoded sample is from the input.
import fs from 'node:fs';
import path from 'node:path';
import { decodeBrr, encodeBrr, readWav, resamplePcm } from '../dist/dsp.js';

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const v = Number(args[i + 1]);
  args.splice(i, 2);
  if (!Number.isInteger(v) || v < 0) throw new Error(`${name} needs a whole number`);
  return v;
};
try {
  const rate = flag('--rate');
  if (rate === 0) throw new Error('--rate needs a positive whole number');
  const loopStart = flag('--loop');
  const [inPath, outPath] = args;
  if (!inPath || !outPath || args.length > 2) {
    console.error('usage: rosie-brr <in.wav> <out.brr> [--rate N] [--loop SAMPLE]');
    process.exit(2);
  }
  const wav = readWav(new Uint8Array(fs.readFileSync(inPath)));
  const pcm = rate && rate !== wav.rate ? resamplePcm(wav.pcm, wav.rate, rate) : wav.pcm;
  const brr = encodeBrr(pcm, { loopStart });
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, brr);
  const back = decodeBrr(brr);
  let sq = 0;
  for (let i = 0; i < pcm.length; i++) sq += (back[i] - pcm[i]) ** 2;
  const rms = pcm.length ? Math.sqrt(sq / pcm.length) : 0;
  const pitch = Math.min(0x3fff, Math.round(((rate ?? wav.rate) * 0x1000) / 32000));
  console.log(
    `${outPath}: ${brr.length} bytes, ${brr.length / 9} blocks, ${pcm.length} samples at ` +
      `${rate ?? wav.rate} Hz; root 0x${pitch.toString(16)}` +
      (loopStart !== undefined ? `; loopBlock ${loopStart / 16}` : '') +
      `; rms error ${rms.toFixed(1)}`,
  );
} catch (e) {
  console.error(`rosie-brr: ${e.message}`);
  process.exit(1);
}
