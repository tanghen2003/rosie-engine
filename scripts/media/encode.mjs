// PNG and animated PNG (APNG) encoders for the README media, in plain Node (zlib only),
// and a WAV writer for sound.
// Pictures are RGBA buffers as a RasterOutput renders them; alpha is ignored.
import zlib from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

// A picture { rgba, w, h } scaled up by a whole number, nearest neighbour.
function scaled({ rgba, w, h }, scale) {
  if (scale === 1) return { rgba, w, h };
  const W = w * scale,
    H = h * scale,
    out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const sy = ((y / scale) | 0) * w;
    for (let x = 0; x < W; x++) {
      const i = (sy + ((x / scale) | 0)) * 4,
        o = (y * W + x) * 4;
      out[o] = rgba[i];
      out[o + 1] = rgba[i + 1];
      out[o + 2] = rgba[i + 2];
      out[o + 3] = 255;
    }
  }
  return { rgba: out, w: W, h: H };
}

// One PNG chunk: length, type, data, CRC.
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
}

// Deflated RGB rows of the box (x0, y0, bw, bh) of a w-wide RGBA picture. Each row is
// filtered by Sub or Up, whichever changes fewer bytes (pixel art repeats a lot).
function rgbRows(rgba, w, x0, y0, bw, bh) {
  const stride = bw * 3,
    raw = Buffer.alloc((stride + 1) * bh);
  let above = new Uint8Array(stride);
  for (let y = 0; y < bh; y++) {
    const row = new Uint8Array(stride);
    for (let x = 0; x < bw; x++) {
      const i = ((y0 + y) * w + x0 + x) * 4;
      row[x * 3] = rgba[i];
      row[x * 3 + 1] = rgba[i + 1];
      row[x * 3 + 2] = rgba[i + 2];
    }
    let sub = 0,
      up = 0;
    for (let i = 0; i < stride; i++) {
      if (row[i] !== (i >= 3 ? row[i - 3] : 0)) sub++;
      if (row[i] !== above[i]) up++;
    }
    const o = y * (stride + 1),
      useUp = up < sub;
    raw[o] = useUp ? 2 : 1;
    for (let i = 0; i < stride; i++)
      raw[o + 1 + i] = row[i] - (useUp ? above[i] : i >= 3 ? row[i - 3] : 0);
    above = row;
  }
  return zlib.deflateSync(raw, { level: 9 });
}

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const END = () => chunk('IEND', Buffer.alloc(0));
function header(w, h) {
  const d = Buffer.alloc(13);
  d.writeUInt32BE(w, 0);
  d.writeUInt32BE(h, 4);
  d[8] = 8; // bit depth
  d[9] = 2; // RGB
  return chunk('IHDR', d);
}

// An RGB PNG of a picture.
function encodePng(pic, scale = 1) {
  const { rgba, w, h } = scaled(pic, scale);
  return Buffer.concat([
    SIGNATURE,
    header(w, h),
    chunk('IDAT', rgbRows(rgba, w, 0, 0, w, h)),
    END(),
  ]);
}

// The box [x0, y0, x1, y1] of pixels that differ between two RGBA pictures.
function changedBox(cur, prev, w, h) {
  let [x0, y0, x1, y1] = [w, h, -1, -1];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (cur[i] !== prev[i] || cur[i + 1] !== prev[i + 1] || cur[i + 2] !== prev[i + 2]) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  return x1 < 0 ? [0, 0, 0, 0] : [x0, y0, x1, y1];
}

// The fcTL chunk of one frame: its box and how long it shows.
function frameControl(seq, [x0, y0, x1, y1], delay) {
  const d = Buffer.alloc(26);
  d.writeUInt32BE(seq, 0);
  d.writeUInt32BE(x1 - x0 + 1, 4);
  d.writeUInt32BE(y1 - y0 + 1, 8);
  d.writeUInt32BE(x0, 12);
  d.writeUInt32BE(y0, 16);
  d.writeUInt16BE(delay, 20);
  d.writeUInt16BE(100, 22); // delay in hundredths; dispose and blend stay 0 (none, source)
  return chunk('fcTL', d);
}

// An animated PNG of pictures of one size, looping, each shown for `delay` hundredths of
// a second. Each frame after the first stores only the box that changed.
function encodeApng(pics, { scale = 1, delay = 3 } = {}) {
  const frames = pics.map((p) => scaled(p, scale));
  const { w, h } = frames[0];
  const actl = Buffer.alloc(8);
  actl.writeUInt32BE(frames.length, 0); // frame count; play count 0 loops forever
  const parts = [SIGNATURE, header(w, h), chunk('acTL', actl)];
  let seq = 0;
  frames.forEach(({ rgba }, f) => {
    const box = f ? changedBox(rgba, frames[f - 1].rgba, w, h) : [0, 0, w - 1, h - 1];
    parts.push(frameControl(seq++, box, delay));
    const data = rgbRows(rgba, w, box[0], box[1], box[2] - box[0] + 1, box[3] - box[1] + 1);
    if (f === 0) parts.push(chunk('IDAT', data));
    else {
      const n = Buffer.alloc(4);
      n.writeUInt32BE(seq++);
      parts.push(chunk('fdAT', Buffer.concat([n, data])));
    }
  });
  parts.push(END());
  return Buffer.concat(parts);
}

// A mono 16-bit PCM WAV file of `samples` (an Int16Array) at `rate` samples per second.
function encodeWav(samples, rate) {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + samples.length * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); // fmt chunk size
  b.writeUInt16LE(1, 20); // PCM
  b.writeUInt16LE(1, 22); // mono
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28); // bytes per second
  b.writeUInt16LE(2, 32); // bytes per sample frame
  b.writeUInt16LE(16, 34); // bits per sample
  b.write('data', 36);
  b.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) b.writeInt16LE(samples[i], 44 + i * 2);
  return b;
}

export { encodePng, encodeApng, encodeWav };
