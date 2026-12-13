// Songs and sound effects for SnesDsp as plain data, and where they go in audio RAM.
//
// A song is instruments (BRR samples with an envelope) and notes placed on video frames,
// the same clock as VirtualSnesAudio's music position, so a song position is a frame
// number. SnesSequencer turns the notes into key on / key off and register writes. This is
// a data format of ROSIE's, not an SPC700 sound driver.
//
// Audio RAM layout (snesAramLayout): the sample directory at 0x0200 (up to 64 instruments),
// sample data from 0x0300, the echo buffer at the top (delay * 2048 bytes). Everything must
// fit in the 64 KiB, as on the console: the layout reports how much each part uses.
import { BRR_BLOCK_BYTES } from './SnesBrr.js';
import { SnesEchoRegs } from './SnesDspEcho.js';

type SnesAdsr = { attack: number; decay: number; sustainLevel: number; sustainRate: number };

type SnesInstrument = {
  // BRR bytes, whole 9-byte blocks; the last block has the end flag (and the loop flag to
  // loop back to block `loopBlock`).
  brr: ArrayLike<number>;
  loopBlock?: number;
  // DSP pitch of note 0 (default 0x1000: the sample's own rate at 32 kHz).
  root?: number;
  // Envelope (default: fastest attack, hold at full level), or a GAIN byte instead.
  adsr?: SnesAdsr;
  gain?: number;
};

type SnesSongNote = {
  // First frame, length in frames (key off after it), voice 0..7.
  at: number;
  length: number;
  voice: number;
  instrument: string;
  // Semitones from the instrument's root pitch (negative is lower).
  note?: number;
  volume?: number; // 0..127 (default 100)
  pan?: number; // -64 (left) .. 64 (right), default 0
};

type SnesSong = {
  instruments: Readonly<Record<string, SnesInstrument>>;
  notes: readonly SnesSongNote[];
  // Length in frames; with `loopStart` the song loops back to that frame at the end.
  length: number;
  loopStart?: number;
  // Echo settings while the song plays; voices with `echo` true in `echoVoices` use it.
  echo?: Partial<Pick<SnesEchoRegs, 'delay' | 'feedback' | 'volLeft' | 'volRight' | 'fir'>>;
  echoVoices?: number;
  mainVolume?: number;
};

const DIR_PAGE = 0x02;
const DATA_START = 0x0300;
const MAX_INSTRUMENTS = 64;

// Where each instrument starts, its directory number, and how the 64 KiB are shared.
type SnesAramLayout = {
  samples: Map<string, { number: number; start: number; loop: number }>;
  dirPage: number;
  echoPage: number;
  // Bytes used by sample data and by the echo buffer, and what is left between them.
  sampleBytes: number;
  echoBytes: number;
  free: number;
};

type Placed = Map<string, { number: number; start: number; loop: number; bytes: number }>;

// Places each instrument once, in order, from DATA_START.
function placeSamples(songs: readonly Pick<SnesSong, 'instruments'>[]): Placed {
  const samples: Placed = new Map();
  let at = DATA_START;
  for (const song of songs)
    for (const [name, ins] of Object.entries(song.instruments)) {
      if (samples.has(name)) continue;
      if (samples.size === MAX_INSTRUMENTS) throw new RangeError('more than 64 instruments');
      if (ins.brr.length === 0 || ins.brr.length % BRR_BLOCK_BYTES)
        throw new RangeError(`instrument ${name}: BRR data must be whole 9-byte blocks`);
      const loop = at + (ins.loopBlock ?? 0) * BRR_BLOCK_BYTES;
      samples.set(name, { number: samples.size, start: at, loop, bytes: ins.brr.length });
      at += ins.brr.length;
    }
  return samples;
}

const echoSize = (delay: number) => (delay ? (delay & 15) * 2048 : 256);

// Places the instruments of every song given (in order, each once) and an echo buffer of
// `echoDelay` steps. Throws if they do not fit, saying by how much.
function snesAramLayout(
  songs: readonly Pick<SnesSong, 'instruments'>[],
  echoDelay = 0,
): SnesAramLayout {
  const placed = placeSamples(songs);
  const samples = new Map<string, { number: number; start: number; loop: number }>();
  let at = DATA_START;
  for (const [name, p] of placed) {
    samples.set(name, { number: p.number, start: p.start, loop: p.loop });
    at += p.bytes;
  }
  const echoBytes = echoSize(echoDelay);
  const echoStart = 0x10000 - echoBytes;
  const free = echoStart - at;
  if (free < 0)
    throw new RangeError(
      `audio RAM: ${at - DATA_START} bytes of samples and ${echoBytes} of echo do not fit (${-free} over)`,
    );
  return {
    samples,
    dirPage: DIR_PAGE,
    echoPage: echoStart >> 8,
    sampleBytes: at - DATA_START,
    echoBytes,
    free,
  };
}

// One part of audio RAM in a budget report.
type SnesAramPart = { name: string; start: number; bytes: number };

type SnesAramReport = {
  parts: SnesAramPart[];
  used: number;
  // Bytes left (negative: how far over 64 KiB).
  free: number;
  fits: boolean;
  // The report as text, one part per line, for a build log.
  lines: string[];
};

// How the 64 KiB would be shared, without throwing when they do not fit: the reserved
// low pages (zero page and stack), the sample directory, each sample, the echo buffer.
function snesAramReport(
  songs: readonly Pick<SnesSong, 'instruments'>[],
  echoDelay = 0,
): SnesAramReport {
  const placed = placeSamples(songs);
  const parts: SnesAramPart[] = [
    { name: 'reserved (zero page, stack)', start: 0, bytes: DIR_PAGE << 8 },
    { name: `sample directory (${placed.size} of 64)`, start: DIR_PAGE << 8, bytes: 0x100 },
  ];
  for (const [name, p] of placed)
    parts.push({
      name: `${name} (${p.bytes / BRR_BLOCK_BYTES} blocks)`,
      start: p.start,
      bytes: p.bytes,
    });
  const echoBytes = echoSize(echoDelay);
  parts.push({
    name: `echo buffer (delay ${echoDelay & 15})`,
    start: 0x10000 - echoBytes,
    bytes: echoBytes,
  });
  const used = parts.reduce((n, p) => n + p.bytes, 0);
  const free = 0x10000 - used;
  const hex = (n: number) => '0x' + n.toString(16).padStart(4, '0');
  const lines = [
    free >= 0
      ? `audio RAM: ${used} of 65536 bytes used, ${free} free`
      : `audio RAM: ${used} of 65536 bytes, ${-free} over`,
    ...parts.map((p) => `  ${hex(p.start)} ${String(p.bytes).padStart(6)}  ${p.name}`),
  ];
  return { parts, used, free, fits: free >= 0, lines };
}

// DSP pitch for a semitone offset from `root`: equal temperament from a 12-entry integer
// table (no Math.pow), octaves by shifts, clamped to 14 bits.
const SEMITONE = Int32Array.of(
  4096,
  4340,
  4598,
  4871,
  5161,
  5468,
  5793,
  6137,
  6502,
  6889,
  7298,
  7732,
);
function notePitch(root: number, note: number): number {
  const octave = Math.floor(note / 12),
    step = note - octave * 12;
  let p = root * SEMITONE[step]!;
  p = octave >= 0 ? p * (1 << octave) : Math.floor(p / (1 << -octave));
  return Math.max(0, Math.min(0x3fff, Math.floor(p / 4096)));
}

// The song frame for music position `frame`: the song loops from loopStart to its end, or
// stops (returns -1) past the end.
function songFrame(song: Pick<SnesSong, 'length' | 'loopStart'>, frame: number): number {
  if (frame < song.length) return frame;
  if (song.loopStart === undefined || song.loopStart >= song.length) return -1;
  return song.loopStart + ((frame - song.loopStart) % (song.length - song.loopStart));
}

export {
  SnesAdsr,
  SnesInstrument,
  SnesSongNote,
  SnesSong,
  SnesAramLayout,
  snesAramLayout,
  SnesAramPart,
  SnesAramReport,
  snesAramReport,
  notePitch,
  songFrame,
};
