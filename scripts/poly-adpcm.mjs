// Turns a WAV file (16-bit PCM, mono or stereo) into poly's block ADPCM, for the sound
// memory of @rosie-engine/poly/audio. Stereo is mixed down to mono. Writes a JSON file
// { rate, loopStart, data } with the blocks in base64; a game decodes the base64 and
// passes { data, rate } to VirtualSpu.load.
//
//   node scripts/poly-adpcm.mjs in.wav out.json [--loop <sample>]
//
// Run `npx tsc -b` first: it uses the built package.
import { readFileSync, writeFileSync } from 'node:fs';
import { encodeAdpcm, decodeAdpcm } from '@rosie-engine/poly/audio';

// The samples (mono) and rate of a 16-bit PCM WAV file.
function readWav(buf) {
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE')
    throw new Error('not a WAV file');
  let fmt = null;
  for (let at = 12; at + 8 <= buf.length;) {
    const id = buf.toString('ascii', at, at + 4),
      size = buf.readUInt32LE(at + 4),
      body = at + 8;
    if (id === 'fmt ') {
      fmt = {
        format: buf.readUInt16LE(body),
        channels: buf.readUInt16LE(body + 2),
        rate: buf.readUInt32LE(body + 4),
        bits: buf.readUInt16LE(body + 14),
      };
    } else if (id === 'data') {
      if (!fmt || fmt.format !== 1 || fmt.bits !== 16) throw new Error('only 16-bit PCM WAV files');
      const n = Math.floor(size / (2 * fmt.channels)),
        pcm = new Int16Array(n);
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let c = 0; c < fmt.channels; c++)
          sum += buf.readInt16LE(body + 2 * (i * fmt.channels + c));
        pcm[i] = Math.trunc(sum / fmt.channels);
      }
      return { pcm, rate: fmt.rate };
    }
    at = body + size + (size & 1);
  }
  throw new Error('no data chunk');
}

const [input, output, flag, loopArg] = process.argv.slice(2);
if (!input || !output || (flag !== undefined && flag !== '--loop')) {
  console.error('usage: node scripts/poly-adpcm.mjs in.wav out.json [--loop <sample>]');
  process.exit(1);
}
const { pcm, rate } = readWav(readFileSync(input));
const loopStart = flag ? Number(loopArg) : undefined;
const sample = encodeAdpcm(pcm, { rate, ...(loopStart === undefined ? {} : { loopStart }) });
// The error the encoding adds, so a user can tell a sound that suffers.
const back = decodeAdpcm(sample.data);
let err = 0;
for (let i = 0; i < pcm.length; i++) err += Math.abs(back[i] - pcm[i]);
writeFileSync(
  output,
  JSON.stringify({
    rate,
    loopStart: loopStart ?? -1,
    data: Buffer.from(sample.data).toString('base64'),
  }),
);
console.log(
  `${input}: ${pcm.length} samples at ${rate} Hz -> ${sample.data.length} bytes ` +
    `(mean error ${(err / Math.max(1, pcm.length)).toFixed(1)})`,
);
