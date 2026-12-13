// readSeq: the era's SEQ music file as a SpuSong. A SEQ file is one MIDI track with a
// header of its own: "pQES", a version (4 bytes), ticks per quarter note (2 bytes), the
// tempo in microseconds per quarter note (3 bytes) and a time signature (2 bytes), all big
// endian; then MIDI events with delta times and running status, up to the end-of-track
// event.
// - Notes, program changes, controllers, pitch bend and tempo events become SpuSong
//   events; aftertouch, system exclusive and other meta events are skipped.
// - Loop marks, as the era's sound library wrote them: controller 99 (NRPN) with value 20
//   marks the loop start, with value 30 the loop end; they become the song's loop. The
//   other NRPN and data-entry controllers (98, 99, 6, 38) are skipped.
// SEP files (several sequences in one) are not read.
import { SpuSong, SpuSongEvent, checkSong } from './SpuSong.js';

// A reader over the bytes that throws when the data runs out.
class Bytes {
  i = 0;
  constructor(private readonly b: Uint8Array) {}
  get done(): boolean {
    return this.i >= this.b.length;
  }
  byte(): number {
    if (this.i >= this.b.length) throw new RangeError(`seq: cut short at byte ${this.i}`);
    return this.b[this.i++]!;
  }
  // A big-endian number of n bytes.
  big(n: number): number {
    let v = 0;
    for (let k = 0; k < n; k++) v = v * 256 + this.byte();
    return v;
  }
  // A MIDI variable-length number (7 bits a byte, the high bit: more).
  vlq(): number {
    let v = 0;
    for (let k = 0; k < 4; k++) {
      const c = this.byte();
      v = v * 128 + (c & 127);
      if (!(c & 128)) return v;
    }
    throw new RangeError(`seq: a delta time over four bytes at byte ${this.i}`);
  }
}

type Parsed = { events: SpuSongEvent[]; loop: { start?: number; end?: number }; end: number };

// One channel message with status `st` at tick `at`, into `out`.
function channelEvent(r: Bytes, st: number, at: number, out: Parsed): void {
  const ch = st & 15,
    kind = st >> 4,
    a = r.byte();
  if (kind === 0xc) out.events.push({ at, ch, type: 'program', program: a });
  if (kind === 0xc || kind === 0xd) return;
  const b = r.byte();
  if (kind === 0x8 || (kind === 0x9 && b === 0)) out.events.push({ at, ch, type: 'off', key: a });
  else if (kind === 0x9) out.events.push({ at, ch, type: 'on', key: a, velocity: b });
  else if (kind === 0xe) out.events.push({ at, ch, type: 'bend', value: a + b * 128 - 8192 });
  else if (kind === 0xb) {
    if (a === 99 && b === 20) out.loop.start = at;
    else if (a === 99 && b === 30) out.loop.end = at;
    else if (a !== 98 && a !== 99 && a !== 6 && a !== 38)
      out.events.push({ at, ch, type: 'control', control: a, value: b });
  }
}

// A meta event (after 0xff) at tick `at`; true at the end of the track.
function metaEvent(r: Bytes, at: number, out: Parsed): boolean {
  const type = r.byte(),
    len = r.vlq();
  if (type === 0x2f) return true;
  if (type === 0x51 && len === 3) out.events.push({ at, type: 'tempo', tempo: r.big(3) });
  else for (let k = 0; k < len; k++) r.byte();
  return false;
}

function readSeq(bytes: Uint8Array): SpuSong {
  const r = new Bytes(bytes);
  if (bytes.length < 15 || r.big(4) !== 0x70514553) throw new RangeError('seq: not a SEQ file');
  r.big(4); // version
  const resolution = r.big(2),
    tempo = r.big(3);
  r.big(2); // time signature
  const out: Parsed = { events: [], loop: {}, end: 0 };
  let at = 0,
    status = 0;
  while (!r.done) {
    at += r.vlq();
    let st = r.byte();
    if (st < 0x80) {
      if (!status) throw new RangeError(`seq: data byte with no status at byte ${r.i - 1}`);
      r.i--;
      st = status;
    }
    if (st === 0xff) {
      if (metaEvent(r, at, out)) break;
    } else if (st === 0xf0 || st === 0xf7) {
      const len = r.vlq();
      r.i += len;
    } else if (st >= 0xf0)
      throw new RangeError(`seq: status ${st.toString(16)} at byte ${r.i - 1}`);
    else channelEvent(r, (status = st), at, out);
  }
  const song: SpuSong = { resolution, tempo, events: out.events, length: at };
  const { start, end } = out.loop;
  if (end !== undefined && end > (start ?? 0)) song.loop = { start: start ?? 0, end };
  checkSong(song);
  return song;
}

export { readSeq };
