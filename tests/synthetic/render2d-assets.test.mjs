// render2d assets: the PNG decoder (against PNGs made here with Node's zlib, every colour
// type, bit depth, filter and compression level), asset packs, the build step's style
// checks and the rosie-pack command.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fnv32 } from '@rosie-engine/core';
import {
  decodePng,
  imageFromPng,
  inflateZlib,
  AssetPack,
  encodeAssetPack,
  buildAssetPack,
  checkStyle,
  Image2d,
  rgba,
  Stage,
  PACK_MAGIC,
} from '@rosie-engine/render2d';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, m) => (assert.throws(f, m), checks++);

// ---- a small PNG encoder (test side) ----
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data, badCrc = false) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(
    (crc32(out.subarray(4, 8 + data.length)) ^ (badCrc ? 1 : 0)) >>> 0,
    8 + data.length,
  );
  return out;
}
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };
// samples: one array of integers per row (channels * width values).
function png({
  width,
  height,
  type,
  depth,
  samples,
  palette,
  trns,
  filter = (y) => y % 5,
  level = 6,
  split = 0,
  interlace = 0,
  badCrc = false,
  extra = [],
}) {
  const ch = CHANNELS[type];
  const rowBytes = Math.ceil((width * ch * depth) / 8);
  const bpp = Math.max(1, (ch * depth) >> 3);
  const raw = [];
  for (let y = 0; y < height; y++) {
    const row = new Uint8Array(rowBytes);
    samples[y].forEach((v, i) => {
      if (depth === 16) ((row[i * 2] = v >> 8), (row[i * 2 + 1] = v & 255));
      else if (depth === 8) row[i] = v;
      else {
        const bit = i * depth;
        row[bit >> 3] |= v << (8 - depth - (bit & 7));
      }
    });
    raw.push(row);
  }
  const filtered = [];
  for (let y = 0; y < height; y++) {
    const f = filter(y),
      cur = raw[y],
      prev = y ? raw[y - 1] : new Uint8Array(rowBytes);
    const out = new Uint8Array(rowBytes + 1);
    out[0] = f;
    for (let i = 0; i < rowBytes; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0,
        b = prev[i],
        c = i >= bpp ? prev[i - bpp] : 0;
      let p = 0;
      if (f === 1) p = a;
      else if (f === 2) p = b;
      else if (f === 3) p = (a + b) >> 1;
      else if (f === 4) {
        const q = a + b - c,
          pa = Math.abs(q - a),
          pb = Math.abs(q - b),
          pc = Math.abs(q - c);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[i + 1] = (cur[i] - p) & 255;
    }
    filtered.push(out);
  }
  const z = zlib.deflateSync(Buffer.concat(filtered), { level });
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = depth;
  ihdr[9] = type;
  ihdr[12] = interlace;
  const parts = [Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), ...extra];
  if (palette) parts.push(chunk('PLTE', Uint8Array.from(palette.flat())));
  if (trns) parts.push(chunk('tRNS', Uint8Array.from(trns)));
  if (split)
    for (let i = 0; i < z.length; i += split)
      parts.push(chunk('IDAT', z.subarray(i, i + split), badCrc && i === 0));
  else parts.push(chunk('IDAT', z, badCrc));
  parts.push(chunk('IEND', new Uint8Array(0)));
  return new Uint8Array(Buffer.concat(parts));
}
let seed = 12345;
const rnd = (n) => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) % n;
const grid = (w, h, f) =>
  Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => f(x, y)).flat());
const rgbaAt = (d, x, y) =>
  Array.from(d.rgba.subarray((y * d.width + x) * 4, (y * d.width + x) * 4 + 4));

// ---- PNG: every colour type and depth ----
{
  // RGBA 8, every filter type, several IDAT chunks, three compression levels.
  const w = 37,
    h = 23;
  const px = grid(w, h, () => [rnd(256), rnd(256), rnd(256), rnd(256)]);
  for (const level of [0, 1, 9]) {
    const d = decodePng(
      png({ width: w, height: h, type: 6, depth: 8, samples: px, level, split: 100 }),
    );
    eq([d.width, d.height], [w, h]);
    eq(Array.from(d.rgba), px.flat(), `RGBA8 level ${level}`);
  }
  // A big stored (level 0) stream: several stored blocks of up to 65535 bytes.
  const bigW = 300,
    bigH = 120;
  const big = grid(bigW, bigH, (x, y) => [x & 255, y, (x * y) & 255, 255]);
  eq(
    Array.from(
      decodePng(png({ width: bigW, height: bigH, type: 6, depth: 8, samples: big, level: 0 })).rgba,
    ),
    big.flat(),
    'stored blocks',
  );
  // Repetitive data: long matches (dynamic Huffman with back references).
  const stripes = grid(200, 50, (x) => [x % 7 ? 10 : 200, 20, 30, 255]);
  eq(
    Array.from(
      decodePng(png({ width: 200, height: 50, type: 6, depth: 8, samples: stripes, level: 9 }))
        .rgba,
    ),
    stripes.flat(),
    'back references',
  );

  // RGB 8 and 16, with a tRNS colour key.
  const rgb = grid(5, 4, (x, y) => [x * 50, y * 60, 7]);
  const d2 = decodePng(
    png({ width: 5, height: 4, type: 2, depth: 8, samples: rgb, trns: [0, 50, 0, 60, 0, 7] }),
  );
  eq(rgbaAt(d2, 1, 1), [50, 60, 7, 0], 'tRNS key colour is transparent');
  eq(rgbaAt(d2, 2, 1), [100, 60, 7, 255]);
  const rgb16 = grid(3, 2, (x) => [x * 0x1234, 0xffff, 0x00ff]);
  const d3 = decodePng(
    png({
      width: 3,
      height: 2,
      type: 2,
      depth: 16,
      samples: rgb16,
      trns: [0x12, 0x34, 0xff, 0xff, 0x00, 0xff],
    }),
  );
  eq(rgbaAt(d3, 1, 0), [0x12, 0xff, 0x00, 0], '16-bit: high byte; the key compares all 16 bits');
  eq(rgbaAt(d3, 2, 0), [0x24, 0xff, 0x00, 255]);

  // Grey at 1, 2, 4, 8 and 16 bits, scaled to 0..255; a grey tRNS key.
  for (const depth of [1, 2, 4, 8, 16]) {
    const max = (1 << depth) - 1;
    const g = grid(11, 3, (x, y) => [(x + y) % (max + 1)]);
    const d = decodePng(png({ width: 11, height: 3, type: 0, depth, samples: g, trns: [0, 1] }));
    const to8 = (v) => (depth === 16 ? v >> 8 : Math.round((v * 255) / max));
    eq(
      rgbaAt(d, 2, 0),
      [to8(2 % (max + 1)), to8(2 % (max + 1)), to8(2 % (max + 1)), 2 % (max + 1) === 1 ? 0 : 255],
      `grey ${depth}`,
    );
    eq(rgbaAt(d, 1, 0)[3], 0, `grey ${depth}: tRNS key 1`);
    eq(rgbaAt(d, 0, 0), [0, 0, 0, 255]);
  }
  // Grey + alpha 8 and 16.
  const ga = decodePng(
    png({ width: 2, height: 1, type: 4, depth: 8, samples: [[10, 20, 30, 40]] }),
  );
  eq(Array.from(ga.rgba), [10, 10, 10, 20, 30, 30, 30, 40]);
  const ga16 = decodePng(
    png({ width: 1, height: 1, type: 4, depth: 16, samples: [[0xabcd, 0x8000]] }),
  );
  eq(Array.from(ga16.rgba), [0xab, 0xab, 0xab, 0x80]);
  const rgba16 = decodePng(
    png({ width: 1, height: 1, type: 6, depth: 16, samples: [[0x0102, 0x0304, 0x0506, 0xff07]] }),
  );
  eq(Array.from(rgba16.rgba), [1, 3, 5, 255]);

  // Palette at 1, 2, 4 and 8 bits, with per-entry alpha.
  for (const depth of [1, 2, 4, 8]) {
    const n = Math.min(1 << depth, 6);
    const pal = Array.from({ length: n }, (_, i) => [i * 40, 255 - i * 40, i * 7]);
    const idx = grid(9, 2, (x, y) => [(x + y) % n]);
    const d = decodePng(
      png({ width: 9, height: 2, type: 3, depth, samples: idx, palette: pal, trns: [128] }),
    );
    eq(rgbaAt(d, 0, 0), [...pal[0], 128], `palette ${depth}: entry 0 with alpha 128`);
    eq(rgbaAt(d, 1, 0), [...pal[1], 255], `palette ${depth}: entries past tRNS are opaque`);
  }
  // Ancillary chunks (gAMA here) are ignored: no colour management.
  const withGamma = png({
    width: 1,
    height: 1,
    type: 2,
    depth: 8,
    samples: [[200, 100, 50]],
    extra: [chunk('gAMA', Uint8Array.of(0, 0, 0x5b, 0x8e))],
  });
  eq(Array.from(decodePng(withGamma).rgba), [200, 100, 50, 255], 'gamma is ignored');
  const img = imageFromPng(withGamma);
  eq([img.width, img.get(0, 0)], [1, rgba(200, 100, 50)], 'imageFromPng');
}

// ---- PNG and zlib errors ----
{
  const good = png({
    width: 2,
    height: 2,
    type: 6,
    depth: 8,
    samples: grid(2, 2, () => [1, 2, 3, 4]),
  });
  throws(() => decodePng(Uint8Array.of(1, 2, 3)), /not a PNG/);
  throws(() => decodePng(good.subarray(0, 30)), /ends early/);
  throws(
    () =>
      decodePng(
        png({
          width: 2,
          height: 2,
          type: 6,
          depth: 8,
          samples: grid(2, 2, () => [1, 2, 3, 4]),
          badCrc: true,
        }),
      ),
    /bad CRC in IDAT/,
  );
  throws(
    () =>
      decodePng(
        png({ width: 1, height: 1, type: 6, depth: 8, samples: [[1, 2, 3, 4]], interlace: 1 }),
      ),
    /interlaced/,
  );
  throws(
    () => decodePng(png({ width: 1, height: 1, type: 2, depth: 4, samples: [[1, 2, 3]] })),
    /colour type 2 with bit depth 4/,
  );
  throws(
    () => decodePng(png({ width: 1, height: 1, type: 3, depth: 8, samples: [[0]] })),
    /without PLTE/,
  );
  throws(
    () =>
      decodePng(
        png({ width: 2, height: 1, type: 3, depth: 8, samples: [[0, 5]], palette: [[1, 2, 3]] }),
      ),
    /palette index 5 at \(1, 0\)/,
  );
  throws(
    () =>
      decodePng(
        png({ width: 1, height: 1, type: 6, depth: 8, samples: [[1, 2, 3, 4]], filter: () => 7 }),
      ),
    /filter type 7/,
  );
  const ihdrOnly = (w, h) => {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(h, 4);
    ihdr[8] = 8;
    ihdr[9] = 6;
    return new Uint8Array(
      Buffer.concat([
        Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
        chunk('IHDR', ihdr),
        chunk('IEND', new Uint8Array(0)),
      ]),
    );
  };
  throws(() => decodePng(ihdrOnly(5000, 1)), /5000x1 is outside/);
  throws(() => decodePng(ihdrOnly(1, 1)), /no IDAT/);
  throws(
    () =>
      decodePng(
        new Uint8Array(
          Buffer.concat([
            Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
            chunk('IEND', new Uint8Array(0)),
          ]),
        ),
      ),
    /no IHDR/,
  );
  // zlib streams
  const z = new Uint8Array(zlib.deflateSync(Buffer.from('hello hello hello hello')));
  eq(Buffer.from(inflateZlib(z)).toString(), 'hello hello hello hello');
  const badSum = z.slice();
  badSum[badSum.length - 1] ^= 1;
  throws(() => inflateZlib(badSum), /checksum mismatch/);
  throws(() => inflateZlib(Uint8Array.of(0x78, 0x9c)), /too short/);
  throws(() => inflateZlib(Uint8Array.of(0x79, 0x9c, 0, 0, 0, 0)), /bad zlib header/);
  throws(() => inflateZlib(z.subarray(0, 6)), /ends early|checksum/);
  throws(() => inflateZlib(Uint8Array.of(0x78, 0x9c, 0b111, 0, 0, 0, 0)), /bad block type/);
  throws(
    () => inflateZlib(Uint8Array.of(0x78, 0x9c, 0b001, 5, 0, 0, 0, 0, 0)),
    /stored block length/,
  );
  eq(inflateZlib(new Uint8Array(zlib.deflateSync(Buffer.alloc(0)))).length, 0, 'empty stream');
  const longRun = Buffer.alloc(100000, 7);
  eq(
    inflateZlib(new Uint8Array(zlib.deflateSync(longRun))).length,
    100000,
    'output grows past the size hint',
  );
}

// ---- asset packs ----
{
  const small = new Image2d(4, 2);
  small.pixels.set([
    rgba(1, 2, 3),
    rgba(4, 5, 6, 128),
    0,
    rgba(1, 2, 3),
    0,
    0,
    rgba(9, 9, 9),
    rgba(1, 2, 3),
  ]);
  const many = new Image2d(20, 20);
  for (let i = 0; i < 400; i++) many.pixels[i] = rgba(i & 255, i >> 8, 7);
  const font = new Image2d(4, 2);
  font.pixels.fill(rgba(255, 255, 255));
  const data = {
    images: { small, many, font },
    frames: {
      'small/a': { image: 'small', sx: 0, sy: 0, w: 2, h: 2 },
      'small/b': { image: 'small', sx: 2, sy: 0, w: 2, h: 2 },
      many: { image: 'many', sx: 0, sy: 0, w: 20, h: 20 },
    },
    groups: { small: ['small/a', 'small/b'] },
    fonts: { tiny: { image: 'font', width: 2, height: 2, chars: 'AB' } },
    tilesets: { ground: { image: 'many', size: 10 } },
  };
  const bytes = encodeAssetPack(data);
  eq(String.fromCharCode(...bytes.subarray(0, 8)), PACK_MAGIC);
  eq(fnv32(bytes), fnv32(encodeAssetPack(data)), 'encoding is deterministic');
  const pack = AssetPack.decode(bytes);
  eq(Array.from(pack.image('small').pixels), Array.from(small.pixels), 'indexed image round trip');
  eq(
    Array.from(pack.image('many').pixels),
    Array.from(many.pixels),
    'RGBA image (400 colours) round trip',
  );
  eq(pack.frame('small/b').sx, 2);
  eq(
    pack.group('small').map((f) => f.sx),
    [0, 2],
  );
  eq(pack.font('tiny').measure('AB').width, 4);
  eq([pack.tileset('ground').count, pack.tileset('ground').opaque], [4, true]);
  eq(pack.names, {
    images: ['font', 'many', 'small'],
    frames: ['many', 'small/a', 'small/b'],
    groups: ['small'],
    fonts: ['tiny'],
    tilesets: ['ground'],
    palettes: [],
  });
  throws(
    () => pack.frame('small/c'),
    /no frame "small\/c" in the asset pack \(it has many, small\/a, small\/b\)/,
  );
  throws(() => pack.font('big'), /no font "big"/);
  throws(
    () =>
      new AssetPack({ ...data, images: {}, frames: {}, groups: {}, fonts: {}, tilesets: {} }).image(
        'x',
      ),
    /no image "x" in the asset pack$/,
  );
  // Indexed images are smaller: 'small' is 8 bytes, 'many' 1600.
  ok(bytes.length < 12 + 600 + 8 + 1600 + 8, `pack is ${bytes.length} bytes`);
  // Errors
  throws(() => AssetPack.decode(Uint8Array.of(1, 2, 3)), /not an asset pack/);
  const cut = bytes.slice(0, 20);
  throws(() => AssetPack.decode(cut), /header ends early/);
  const short = bytes.slice(0, bytes.length - 10);
  throws(() => AssetPack.decode(short), /data ends early/);
  const header = (b) =>
    JSON.parse(
      Buffer.from(
        b.subarray(12, 12 + new DataView(b.buffer, b.byteOffset).getUint32(8, true)),
      ).toString(),
    );
  const withHeader = (h) => {
    const json = Buffer.from(JSON.stringify(h));
    const blob = bytes.subarray(12 + new DataView(bytes.buffer).getUint32(8, true));
    const out = new Uint8Array(12 + json.length + blob.length);
    out.set(bytes.subarray(0, 8));
    new DataView(out.buffer).setUint32(8, json.length, true);
    out.set(json, 12);
    out.set(blob, 12 + json.length);
    return out;
  };
  const h = header(bytes);
  throws(() => AssetPack.decode(withHeader({ ...h, version: 2 })), /version 2/);
  throws(
    () => AssetPack.decode(withHeader({ ...h, frames: { x: [9, 0, 0, 1, 1] } })),
    /frame "x" uses image 9/,
  );
  throws(
    () => AssetPack.decode(withHeader({ ...h, groups: { g: ['nope'] } })),
    /group "g" lists frame "nope"/,
  );
  const badPalette = structuredClone(h);
  badPalette.images[0].palette = [1];
  throws(() => AssetPack.decode(withHeader(badPalette)), /past its palette/);
  const notJson = bytes.slice();
  notJson[12] = 0x7b + 1;
  throws(() => AssetPack.decode(notJson), /not JSON/);
  throws(
    () =>
      encodeAssetPack({
        ...data,
        fonts: { x: { image: 'none', width: 1, height: 1, chars: 'a' } },
      }),
    /font "x" uses image "none"/,
  );
  throws(
    () => encodeAssetPack({ ...data, tilesets: { x: { image: 'none', size: 1 } } }),
    /tileset "x" uses image "none"/,
  );
  throws(
    () => encodeAssetPack({ ...data, frames: { x: { image: 'none', sx: 0, sy: 0, w: 1, h: 1 } } }),
    /frame "x" uses image "none"/,
  );
}

// ---- build step and style checks ----
const solid = (w, h, f) => png({ width: w, height: h, type: 6, depth: 8, samples: grid(w, h, f) });
{
  // hero: a 48x16 strip of three 16x16 frames; frame 1 has 5 colours and a half-transparent
  // pixel (its RGB is in the palette: the palette rule compares RGB only); frame 2 has a
  // colour outside the palette.
  const hero = solid(48, 16, (x, y) => {
    if (x < 16)
      return (x + y) % 3 === 0
        ? [0, 0, 0, 0]
        : [
            [255, 0, 0, 255],
            [0, 0, 0, 255],
          ][(x + y) & 1];
    if (x < 32)
      return x === 20 && y === 3
        ? [255, 0, 0, 100]
        : [
            [1, 0, 0, 255],
            [2, 0, 0, 255],
            [3, 0, 0, 255],
            [4, 0, 0, 255],
            [5, 0, 0, 255],
          ][(x + y) % 5];
    return x === 40 && y === 9 ? [9, 8, 7, 255] : [255, 0, 0, 255];
  });
  const tiles = solid(16, 8, (x) => (x < 8 ? [0, 0, 0, 255] : [255, 0, 0, 255]));
  const font = solid(16, 8, (x, y) => (x < 8 ? [255, 255, 255, y % 2 ? 255 : 0] : [0, 0, 0, 0]));
  const title = solid(10, 6, (x, y) => [x * 20, y * 30, 99, 255]);
  const files = {
    'art/hero.png': hero,
    'art/tiles.png': tiles,
    'art/font.png': font,
    'art/title.png': title,
  };
  const read = (f) =>
    files[f] ??
    (() => {
      throw new Error(`no file ${f}`);
    })();
  const spec = {
    style: {
      colorsPerSprite: 3,
      tileSize: 8,
      alpha: 'binary',
      palette: ['#ff0000', '#000000', '#010000', '#020000', '#030000', '#040000', '#050000'],
    },
    images: {
      hero: {
        file: 'art/hero.png',
        frames: { width: 16, height: 16, names: ['idle', 'run1', 'run2'] },
      },
      ground: { file: 'art/tiles.png', tileset: 8 },
      small: {
        file: 'art/font.png',
        font: { width: 8, height: 8, chars: 'AB' },
        style: { palette: ['#ffffff'] },
      },
      title: { file: 'art/title.png', style: false },
    },
  };
  const { bytes, data, problems } = buildAssetPack(spec, read);
  eq(
    problems.map((p) => [p.image, p.region, p.rule, p.x, p.y]),
    [
      ['hero', 'frame run1', 'colorsPerSprite', 16, 0],
      ['hero', 'frame run1', 'alpha', 20, 3],
      ['hero', 'frame run2', 'palette', 40, 9],
    ],
    'each problem names the image, the region, the rule and the place',
  );
  eq(
    problems[0].message,
    'art/hero.png: frame run1 (x 16, y 0, 16x16): 6 colours, the limit is 3 (transparent not counted)',
  );
  eq(
    problems[2].message,
    'art/hero.png: frame run2 (x 32, y 0, 16x16): colour #090807 at (40, 9) is not in the palette',
  );
  eq(Object.keys(data.frames), ['hero/idle', 'hero/run1', 'hero/run2', 'ground', 'small', 'title']);
  const pack = AssetPack.decode(bytes);
  eq(pack.group('hero').length, 3);
  eq(pack.image('title').get(2, 1), rgba(40, 30, 99), 'pixels come through exactly');
  eq(pack.font('small').glyph('B').sx, 8);
  eq(pack.tileset('ground').count, 2);
  // The pack draws: a frame from it on a Stage.
  const st = new Stage(16, 16);
  st.begin(rgba(0, 0, 0));
  st.image(pack.frame('hero/run2'), 0, 0);
  const b = st.render();
  eq(Array.from(b.subarray((9 * 16 + 8) * 4, (9 * 16 + 8) * 4 + 4)), [9, 8, 7, 255]);

  // Other rules and spec errors.
  const odd = buildAssetPack(
    {
      style: { tileSize: 8 },
      images: { a: { file: 'art/title.png', frames: { width: 5, height: 6, count: 1 } } },
    },
    read,
  );
  eq(
    odd.problems.map((p) => [p.rule, p.region]),
    [['tileSize', 'frame 0']],
  );
  eq(
    odd.problems[0].message,
    'art/title.png: frame 0 (x 0, y 0, 5x6): size 5x6 is not a multiple of the 8-pixel tile',
  );
  eq(
    buildAssetPack({ images: { t: { file: 'art/title.png' } } }, read).problems,
    [],
    'no style, no problems',
  );
  eq(
    checkStyle(
      new Image2d(2, 2),
      [{ label: 'whole image', x: 0, y: 0, w: 2, h: 2 }],
      { colorsPerSprite: 0, alpha: 'binary' },
      { image: 'x', file: 'x.png' },
    ),
    [],
    'transparent pixels are never counted',
  );
  throws(
    () => buildAssetPack({ images: { 'a/b': { file: 'art/title.png' } } }, read),
    /separates frame names/,
  );
  throws(
    () =>
      buildAssetPack(
        {
          images: {
            a: { file: 'art/title.png', tileset: 2, font: { width: 1, height: 1, chars: 'a' } },
          },
        },
        read,
      ),
    /one of frames, tileset or font/,
  );
  throws(
    () => buildAssetPack({ images: { a: { file: 'missing.png' } } }, read),
    /image "a" \(missing.png\): no file missing.png/,
  );
  throws(
    () =>
      buildAssetPack(
        { images: { a: { file: 'art/title.png', frames: { width: 5, height: 6, count: 5 } } } },
        read,
      ),
    /5 frames, but art\/title.png has room for 2/,
  );
  throws(
    () =>
      buildAssetPack(
        {
          images: {
            a: { file: 'art/title.png', frames: { width: 5, height: 6, names: ['x', 'x'] } },
          },
        },
        read,
      ),
    /"x" is used twice/,
  );
  throws(
    () =>
      buildAssetPack(
        { style: { palette: ['red'] }, images: { a: { file: 'art/title.png' } } },
        read,
      ),
    /must be "#rrggbb"/,
  );

  // ---- rosie-pack command ----
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rosie-pack-'));
  try {
    fs.mkdirSync(path.join(dir, 'art'));
    for (const [f, b] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), b);
    fs.writeFileSync(path.join(dir, 'assets.json'), JSON.stringify(spec));
    fs.writeFileSync(
      path.join(dir, 'clean.json'),
      JSON.stringify({ images: { title: { file: 'art/title.png' } } }),
    );
    const bin = fileURLToPath(
      new URL('../../packages/render2d/bin/rosie-pack.mjs', import.meta.url),
    );
    const run = (...args) =>
      spawnSync(process.execPath, [bin, ...args], { cwd: dir, encoding: 'utf8' });
    const failed = run('assets.json', 'out/a.r2d');
    eq(failed.status, 1, 'style problems fail the build');
    ok(
      failed.stderr.includes('error: art/hero.png: frame run1') &&
        !fs.existsSync(path.join(dir, 'out/a.r2d')),
      failed.stderr,
    );
    const warned = run('assets.json', 'out/a.r2d', '--warn');
    eq(warned.status, 0, warned.stderr);
    ok(warned.stdout.includes('3 style warning(s)') && warned.stderr.includes('warning: '));
    eq(
      Buffer.compare(fs.readFileSync(path.join(dir, 'out/a.r2d')), Buffer.from(bytes)),
      0,
      'the command writes the same pack',
    );
    const clean = run('clean.json', 'b.r2d');
    eq([clean.status, clean.stdout.trim().endsWith('0 tilesets')], [0, true], clean.stdout);
    eq(run().status, 2, 'usage');
    const broken = run('missing.json', 'x.r2d');
    ok(broken.status === 1 && broken.stderr.startsWith('rosie-pack: '), broken.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

console.log(`render2d assets: ${checks} checks`);
