// Textures from the era's own video-memory data, as the console games stored it: rectangles
// of 16-bit units (a dump of video memory, or an image file's blocks) that hold texels
// packed 4 or 2 to a unit, or direct colors, and color tables addressed by a clut word.
// - VramImage: a rectangle of units at (x, y) in video memory, row by row;
// - clutPosition / clutWord: a color table's corner from its 16-bit clut word and back
//   (x = (word & 63) * 16, y = (word >> 6) & 511; bit 15 is unused);
// - clutFromVram: the 16 or 256 colors at a clut word, copied out;
// - textureFromVram: the texels of a rectangle, addressed as a texture page and (u, v)
//   inside it, unpacked (low bits first) into a PolyTexture. Sides that are not powers of
//   two are padded with texel 0 (transparent) up to the next power of two.
// - readTim: the era's TIM image file (4, 8 or 16 bits a pixel): its image block and its
//   color-table block, each a VramImage where the file places it;
// - timTexture: a TIM's whole image as a texture, with its n-th color table.
// Colors keep the hardware's meaning, which is poly's: 0 transparent, bit 15 marks the
// texels a semi-transparent draw mixes. Textures made with the same clut array share it, so
// writing into it changes all of them (color cycling).
import { PolyTexture } from './PolyTypes.js';
import { directTexture } from './PolyRaster.js';
import { VRAM_HEIGHT, VRAM_WIDTH } from './VramLayout.js';

type VramImage = { x: number; y: number; w: number; h: number; data: Uint16Array };

// A TIM file's contents: the bit depth, the image and the color tables (null at 16 bits).
type Tim = { depth: 4 | 8 | 15; image: VramImage; clut: VramImage | null };

type VramTextureOptions = {
  x: number; // the texture page's (or any origin's) left column, in units
  y: number; // its top row
  u?: number; // the rectangle's corner inside it, in texels (default 0, 0)
  v?: number;
  w: number; // the rectangle's size in texels
  h: number;
  depth: 4 | 8 | 15;
  clut?: Uint16Array; // 16 or 256 colors for depth 4 or 8 (from clutFromVram)
};

const isInt = (n: number, lo: number, hi: number) => Number.isInteger(n) && n >= lo && n <= hi;
const nextPow2 = (n: number) => (n <= 1 ? 1 : 1 << (32 - Math.clz32(n - 1)));
const log2 = (n: number) => 31 - Math.clz32(n);

// Throws unless the image's size matches its data and it lies inside video memory.
function checkImage(img: VramImage): void {
  const { x, y, w, h, data } = img;
  if (!isInt(x, 0, VRAM_WIDTH - 1) || !isInt(y, 0, VRAM_HEIGHT - 1))
    throw new RangeError(`vram image at ${x},${y}: outside video memory`);
  if (!isInt(w, 1, VRAM_WIDTH - x) || !isInt(h, 1, VRAM_HEIGHT - y))
    throw new RangeError(`vram image ${w}x${h} at ${x},${y}: outside video memory`);
  if (data.length !== w * h) throw new RangeError(`vram image ${w}x${h}: ${data.length} units`);
}

// The unit at (x, y) in video memory, which the image must hold.
function unitAt(img: VramImage, x: number, y: number): number {
  const ix = x - img.x,
    iy = y - img.y;
  if (ix < 0 || iy < 0 || ix >= img.w || iy >= img.h)
    throw new RangeError(
      `vram unit ${x},${y}: not in the ${img.w}x${img.h} image at ${img.x},${img.y}`,
    );
  return img.data[iy * img.w + ix]!;
}

function clutPosition(word: number): { x: number; y: number } {
  if (!isInt(word, 0, 0xffff)) throw new RangeError(`clut word ${word}: 0..0xffff`);
  return { x: (word & 63) * 16, y: (word >> 6) & 511 };
}

function clutWord(x: number, y: number): number {
  if (!isInt(x, 0, VRAM_WIDTH - 16) || x % 16 || !isInt(y, 0, VRAM_HEIGHT - 1))
    throw new RangeError(`clut at ${x},${y}: x a multiple of 16 up to 1008, y 0..511`);
  return (x >> 4) | (y << 6);
}

function clutFromVram(img: VramImage, word: number, depth: 4 | 8): Uint16Array {
  checkImage(img);
  if (depth !== 4 && depth !== 8) throw new RangeError(`clut depth ${String(depth)}: 4 or 8`);
  const { x, y } = clutPosition(word),
    out = new Uint16Array(depth === 4 ? 16 : 256);
  for (let i = 0; i < out.length; i++) out[i] = unitAt(img, x + i, y);
  return out;
}

// Throws unless the options name a rectangle and, for 4 or 8 bits, a table of the size.
function checkTextureOptions(o: VramTextureOptions): void {
  const { u = 0, v = 0, w, h, depth, clut } = o;
  if (depth !== 4 && depth !== 8 && depth !== 15)
    throw new RangeError(`texture depth ${String(depth)}: 4, 8 or 15`);
  if (![u, v].every((n) => isInt(n, 0, 4095)) || !isInt(w, 1, 1024) || !isInt(h, 1, 512))
    throw new RangeError(`texture ${w}x${h} at ${u},${v}: whole texels, at most 1024x512`);
  if (depth !== 15 && clut?.length !== (depth === 4 ? 16 : 256))
    throw new RangeError(`texture depth ${depth}: needs a clut of ${depth === 4 ? 16 : 256}`);
}

function textureFromVram(img: VramImage, o: VramTextureOptions): PolyTexture {
  checkImage(img);
  checkTextureOptions(o);
  const { x, y, u = 0, v = 0, w, h, depth } = o,
    tw = nextPow2(w),
    th = nextPow2(h),
    per = depth === 4 ? 4 : depth === 8 ? 2 : 1,
    bits = 16 / per,
    mask = depth === 15 ? 0xffff : (1 << bits) - 1,
    texels = depth === 15 ? new Uint16Array(tw * th) : new Uint8Array(tw * th);
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const tu = u + c;
      texels[r * tw + c] =
        (unitAt(img, x + Math.trunc(tu / per), y + v + r) >> ((tu % per) * bits)) & mask;
    }
  if (depth === 15) return directTexture(tw, th, texels as Uint16Array);
  return { w: tw, h: th, shift: log2(tw), ox: 0, oy: 0, depth, texels, clut: o.clut! };
}

// A block of a TIM file at byte o: its length (header included), corner, size and units.
function timBlock(dv: DataView, o: number, what: string): { img: VramImage; end: number } {
  if (o + 12 > dv.byteLength) throw new RangeError(`tim: the ${what} block is cut short`);
  const len = dv.getUint32(o, true),
    img = {
      x: dv.getUint16(o + 4, true),
      y: dv.getUint16(o + 6, true),
      w: dv.getUint16(o + 8, true),
      h: dv.getUint16(o + 10, true),
      data: new Uint16Array(0),
    };
  const units = img.w * img.h;
  if (len < 12 + units * 2 || o + 12 + units * 2 > dv.byteLength)
    throw new RangeError(`tim: the ${what} block is cut short`);
  img.data = new Uint16Array(units);
  for (let i = 0; i < units; i++) img.data[i] = dv.getUint16(o + 12 + i * 2, true);
  checkImage(img);
  return { img, end: o + len };
}

function readTim(bytes: Uint8Array): Tim {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 8 || dv.getUint32(0, true) !== 0x10)
    throw new RangeError('tim: not a TIM file');
  const flags = dv.getUint32(4, true),
    mode = flags & 7,
    depth = ([4, 8, 15] as const)[mode];
  if (depth === undefined)
    throw new RangeError(`tim: pixel mode ${mode} (24-bit or mixed) is not a texture`);
  let o = 8,
    clut: VramImage | null = null;
  if (flags & 8) ({ img: clut, end: o } = timBlock(dv, o, 'color table'));
  if (depth !== 15 && !clut) throw new RangeError(`tim: ${depth}-bit image without a color table`);
  const { img: image } = timBlock(dv, o, 'image');
  return { depth, image, clut: depth === 15 ? null : clut };
}

function timTexture(tim: Tim, palette = 0): PolyTexture {
  const { depth, image, clut } = tim,
    per = depth === 4 ? 4 : depth === 8 ? 2 : 1,
    n = depth === 4 ? 16 : 256,
    o = { x: image.x, y: image.y, w: image.w * per, h: image.h, depth };
  if (depth === 15 || !clut) return textureFromVram(image, o);
  const count = Math.floor(clut.data.length / n);
  if (!isInt(palette, 0, count - 1))
    throw new RangeError(`tim palette ${palette}: the file has ${count}`);
  return textureFromVram(image, { ...o, clut: clut.data.slice(palette * n, palette * n + n) });
}

export {
  Tim,
  readTim,
  timTexture,
  VramImage,
  VramTextureOptions,
  clutPosition,
  clutWord,
  clutFromVram,
  textureFromVram,
};
