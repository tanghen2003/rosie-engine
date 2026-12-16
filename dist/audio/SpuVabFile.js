import { adsrFromRegisters } from './SpuEnvelope.js';
const HEADER = 32, PROGRAMS = 128, PROGRAM_BYTES = 16, TONES = 16, TONE_BYTES = 32, SIZES = 256, SAMPLE_RATE = 44100;
const clamp127 = (n) => (n < 0 ? 0 : n > 127 ? 127 : n);
// The VH's size: its fixed parts and a block of tones per program that has tones.
function headerBytes(programs) {
    return HEADER + PROGRAMS * PROGRAM_BYTES + programs * TONES * TONE_BYTES + SIZES * 2;
}
// One tone entry at byte o; null when it plays no sample.
function toneAt(dv, o, c) {
    const { pv, pp, bv, bp, name, samples } = c, vag = dv.getInt16(o + 22, true);
    if (vag <= 0)
        return null;
    if (vag > samples)
        throw new RangeError(`vab: a tone plays sample ${vag} of ${samples}`);
    const u8 = (k) => dv.getUint8(o + k), t = {
        sound: name(vag),
        keyLow: u8(6) & 127,
        keyHigh: u8(7) & 127,
        root: u8(4) & 127,
        fine: u8(5) & 127,
        volume: Math.trunc((u8(2) * pv * bv) / (127 * 127)),
        pan: clamp127(u8(3) + pp + bp - 128),
        adsr: adsrFromRegisters(dv.getUint16(o + 16, true), dv.getUint16(o + 18, true)),
        bendRange: Math.min(48, u8(13)),
    };
    t.volume = clamp127(t.volume);
    if (u8(1) & 4)
        t.reverb = true;
    return t;
}
function readVab(vh, vb, o = {}) {
    const dv = new DataView(vh.buffer, vh.byteOffset, vh.byteLength), name = o.name ?? ((n) => `vab${n}`);
    if (vh.length < HEADER || dv.getUint32(0, true) !== 0x56414270)
        throw new RangeError('vab: not a VAB header');
    const programs = dv.getUint16(18, true), samples = dv.getUint16(22, true), bv = dv.getUint8(24), bp = dv.getUint8(25), size = headerBytes(programs);
    if (programs > PROGRAMS || samples > SIZES - 1)
        throw new RangeError(`vab: ${programs} programs, ${samples} samples`);
    if (vh.length < size)
        throw new RangeError(`vab: the header is cut short (${vh.length} of ${size} bytes)`);
    const bank = {};
    let block = 0;
    for (let p = 0; p < PROGRAMS && block < programs; p++) {
        const po = HEADER + p * PROGRAM_BYTES, count = dv.getUint8(po);
        if (!count)
            continue;
        const c = { pv: dv.getUint8(po + 1), pp: dv.getUint8(po + 4), bv, bp, name, samples }, at = HEADER + PROGRAMS * PROGRAM_BYTES + block++ * TONES * TONE_BYTES, tones = [];
        for (let t = 0; t < Math.min(count, TONES); t++) {
            const tone = toneAt(dv, at + t * TONE_BYTES, c);
            if (tone)
                tones.push(tone);
        }
        bank[p] = tones;
    }
    return {
        bank,
        samples: readSamples(dv, size - SIZES * 2, samples, vb ?? vh.subarray(size), name),
    };
}
// The samples of the body, cut by the size table at byte `table` of the header.
function readSamples(dv, table, count, body, name) {
    const out = [];
    let at = 0;
    for (let n = 1; n <= count; n++) {
        const bytes = dv.getUint16(table + n * 2, true) * 8;
        if (at + bytes > body.length)
            throw new RangeError(`vab: sample ${n} runs past the body (${body.length} bytes)`);
        out.push({ name: name(n), sample: { data: body.slice(at, at + bytes), rate: SAMPLE_RATE } });
        at += bytes;
    }
    return out;
}
export { readVab };
