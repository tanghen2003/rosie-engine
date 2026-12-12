// Asset packs: a game's images, frames, fonts and tilesets in one file, made at build time
// (buildAssetPack, or the rosie-pack command) and read in `prepare`.
//
//   async prepare() {
//     const bytes = new Uint8Array(await (await fetch('assets.r2d')).arrayBuffer());
//     assets = AssetPack.decode(bytes);
//   }
//   ...
//   stage.image(assets.frame('hero/run1'), x, y);
//   const run = assets.group('hero');            // every frame of the hero image, in order
//   stage.text(assets.font('small'), 'HELLO', 8, 8);
//   stage.tilemap(assets.tileset('ground'), map);
//   const water = assets.palette('water');       // a Palette, changed in present
//   stage.image(assets.frame('fish'), x, y, { palette: water });   // an indexed image
//
// The file is the pixels exactly as built: no PNG decoding (and so no colour management) at
// run time, the same bytes in Node and every browser.
//
// Format, version 1:
//   bytes 0-7   "R2DPACK1"
//   bytes 8-11  header length n, little-endian
//   n bytes     header, UTF-8 JSON (below)
//   the rest    pixel data: for each image, at its offset from here, either RGBA (4 bytes a
//               pixel, r g b a) or indexed (1 byte a pixel into the image's palette, given
//               as packed RGBA numbers). Images with at most 256 colours are indexed.
//               An IndexedImage (kind "indexed") is its indices, one byte a pixel, kept
//               as indices: drawn with a Palette at run time.
//   header      { version: 1,
//                 images: [{ name, width, height, offset, palette?,
//                            kind?: "indexed", colors?, transparentZero? }],
//                 palettes?: { name: [packed RGBA] },
//                 frames: { name: [image, sx, sy, w, h] },     image: index into images
//                 groups: { name: [frame names] },
//                 fonts: { name: { image, width, height, chars, advance, lineHeight } },
//                 tilesets: { name: { image, size } } }
import {
  Image2d,
  ImageFrame,
  IndexedImage,
  Palette,
  Tileset,
  tileset as makeTileset,
} from './Image2d.js';
import { BitmapFont } from './BitmapFont.js';

const PACK_MAGIC = 'R2DPACK1';
const PACK_VERSION = 1;

type PackFont = {
  image: string;
  width: number;
  height: number;
  chars: string;
  advance?: number;
  lineHeight?: number;
};

// A pack's contents with images by name: what encodeAssetPack writes and AssetPack holds.
type AssetPackData = {
  images: Record<string, Image2d | IndexedImage>;
  // Named palettes (RGBA colours), each a Palette at run time.
  palettes?: Record<string, number[]>;
  frames: Record<string, { image: string; sx: number; sy: number; w: number; h: number }>;
  groups: Record<string, string[]>;
  fonts: Record<string, PackFont>;
  tilesets: Record<string, { image: string; size: number }>;
};

type Header = {
  version: number;
  images: {
    name: string;
    width: number;
    height: number;
    offset: number;
    palette?: number[];
    kind?: 'indexed';
    colors?: number[];
    transparentZero?: boolean;
  }[];
  palettes?: Record<string, number[]>;
  frames: Record<string, [number, number, number, number, number]>;
  groups: Record<string, string[]>;
  fonts: Record<string, Omit<PackFont, 'image'> & { image: number }>;
  tilesets: Record<string, { image: number; size: number }>;
};

function bad(why: string): never {
  throw new Error(`asset pack: ${why}`);
}

function encodeAssetPack(data: AssetPackData): Uint8Array {
  const names = Object.keys(data.images);
  const index = (name: string, what: string) => {
    const i = names.indexOf(name);
    if (i < 0) bad(`${what} uses image "${name}", which is not in the pack`);
    return i;
  };
  const chunks: Uint8Array[] = [];
  let offset = 0;
  const images: Header['images'] = names.map((name) => {
    const img = data.images[name]!;
    if (img instanceof IndexedImage) {
      chunks.push(img.indices.slice());
      const own = img.palette;
      const entry = {
        name,
        width: img.width,
        height: img.height,
        offset,
        kind: 'indexed' as const,
        ...(own ? { colors: Array.from({ length: own.length }, (_, i) => own.get(i)) } : {}),
        ...(img.transparentZero ? {} : { transparentZero: false }),
      };
      offset += img.indices.length;
      return entry;
    }
    const colors = new Map<number, number>();
    for (const p of img.pixels) {
      if (!colors.has(p)) colors.set(p, colors.size);
      if (colors.size > 256) break;
    }
    let bytes: Uint8Array;
    let palette: number[] | undefined;
    if (colors.size <= 256) {
      palette = [...colors.keys()];
      bytes = new Uint8Array(img.pixels.length);
      img.pixels.forEach((p, i) => (bytes[i] = colors.get(p)!));
    } else {
      bytes = new Uint8Array(img.pixels.length * 4);
      img.pixels.forEach((p, i) => {
        bytes[i * 4] = p & 255;
        bytes[i * 4 + 1] = (p >>> 8) & 255;
        bytes[i * 4 + 2] = (p >>> 16) & 255;
        bytes[i * 4 + 3] = p >>> 24;
      });
    }
    chunks.push(bytes);
    const entry = {
      name,
      width: img.width,
      height: img.height,
      offset,
      ...(palette ? { palette } : {}),
    };
    offset += bytes.length;
    return entry;
  });
  const header: Header = {
    version: PACK_VERSION,
    images,
    ...(data.palettes ? { palettes: data.palettes } : {}),
    frames: Object.fromEntries(
      Object.entries(data.frames).map(([k, f]) => [
        k,
        [index(f.image, `frame "${k}"`), f.sx, f.sy, f.w, f.h],
      ]),
    ),
    groups: data.groups,
    fonts: Object.fromEntries(
      Object.entries(data.fonts).map(([k, f]) => [
        k,
        { ...f, image: index(f.image, `font "${k}"`) },
      ]),
    ),
    tilesets: Object.fromEntries(
      Object.entries(data.tilesets).map(([k, t]) => [
        k,
        { image: index(t.image, `tileset "${k}"`), size: t.size },
      ]),
    ),
  };
  // Checks the references the same way decode will.
  new AssetPack(data);
  const json = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(12 + json.length + offset);
  for (let i = 0; i < 8; i++) out[i] = PACK_MAGIC.charCodeAt(i);
  new DataView(out.buffer).setUint32(8, json.length, true);
  out.set(json, 12);
  let o = 12 + json.length;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

function decodeHeader(bytes: Uint8Array): AssetPackData {
  if (bytes.length < 12 || String.fromCharCode(...bytes.subarray(0, 8)) !== PACK_MAGIC)
    bad('not an asset pack');
  const n = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(8, true);
  if (12 + n > bytes.length) bad('header ends early');
  let h: Header;
  try {
    h = JSON.parse(new TextDecoder().decode(bytes.subarray(12, 12 + n)));
  } catch {
    return bad('header is not JSON');
  }
  if (h.version !== PACK_VERSION) bad(`version ${h.version}; this reader knows ${PACK_VERSION}`);
  const blob = bytes.subarray(12 + n);
  const names = h.images.map((i) => i.name);
  const name = (i: number, what: string) =>
    names[i] ?? bad(`${what} uses image ${i}, which does not exist`);
  const images: Record<string, Image2d | IndexedImage> = {};
  for (const e of h.images) {
    if (e.kind === 'indexed') {
      const count = e.width * e.height;
      if (e.offset < 0 || e.offset + count > blob.length) bad(`image "${e.name}" data ends early`);
      images[e.name] = new IndexedImage(e.width, e.height, blob.slice(e.offset, e.offset + count), {
        transparentZero: e.transparentZero ?? true,
        ...(e.colors ? { palette: new Palette(e.colors) } : {}),
      });
      continue;
    }
    const img = new Image2d(e.width, e.height);
    const count = e.width * e.height;
    const size = e.palette ? count : count * 4;
    if (e.offset < 0 || e.offset + size > blob.length) bad(`image "${e.name}" data ends early`);
    const src = blob.subarray(e.offset, e.offset + size);
    if (e.palette) {
      const pal = e.palette;
      for (let i = 0; i < count; i++) {
        const c = pal[src[i]!];
        if (c === undefined) bad(`image "${e.name}" uses a colour past its palette`);
        img.pixels[i] = c >>> 0;
      }
    } else
      for (let i = 0; i < count; i++)
        img.pixels[i] =
          (src[i * 4]! |
            (src[i * 4 + 1]! << 8) |
            (src[i * 4 + 2]! << 16) |
            (src[i * 4 + 3]! << 24)) >>>
          0;
    images[e.name] = img;
  }
  return {
    images,
    ...(h.palettes ? { palettes: h.palettes } : {}),
    frames: Object.fromEntries(
      Object.entries(h.frames).map(([k, [i, sx, sy, w, hh]]) => [
        k,
        { image: name(i, `frame "${k}"`), sx, sy, w, h: hh },
      ]),
    ),
    groups: h.groups,
    fonts: Object.fromEntries(
      Object.entries(h.fonts).map(([k, f]) => [k, { ...f, image: name(f.image, `font "${k}"`) }]),
    ),
    tilesets: Object.fromEntries(
      Object.entries(h.tilesets).map(([k, t]) => [
        k,
        { image: name(t.image, `tileset "${k}"`), size: t.size },
      ]),
    ),
  };
}

class AssetPack {
  private readonly images = new Map<string, Image2d | IndexedImage>();
  private readonly paletteMap = new Map<string, Palette>();
  private readonly frameMap = new Map<string, ImageFrame>();
  private readonly groupMap = new Map<string, ImageFrame[]>();
  private readonly fontMap = new Map<string, BitmapFont>();
  private readonly tilesetMap = new Map<string, Tileset>();

  constructor(data: AssetPackData) {
    for (const [k, img] of Object.entries(data.images)) this.images.set(k, img);
    for (const [k, colors] of Object.entries(data.palettes ?? {}))
      this.paletteMap.set(k, new Palette(colors));
    const img = (n: string, what: string) =>
      this.images.get(n) ?? bad(`${what} uses image "${n}", which is not in the pack`);
    for (const [k, f] of Object.entries(data.frames))
      this.frameMap.set(k, img(f.image, `frame "${k}"`).frame(f.sx, f.sy, f.w, f.h));
    for (const [k, list] of Object.entries(data.groups))
      this.groupMap.set(
        k,
        list.map(
          (f) =>
            this.frameMap.get(f) ??
            bad(`group "${k}" lists frame "${f}", which is not in the pack`),
        ),
      );
    for (const [k, f] of Object.entries(data.fonts)) {
      const im = img(f.image, `font "${k}"`);
      if (im instanceof IndexedImage) bad(`font "${k}" uses indexed image "${f.image}"`);
      this.fontMap.set(k, new BitmapFont(im, f));
    }
    for (const [k, t] of Object.entries(data.tilesets))
      this.tilesetMap.set(k, makeTileset(img(t.image, `tileset "${k}"`), t.size));
  }

  static decode(bytes: Uint8Array): AssetPack {
    return new AssetPack(decodeHeader(bytes));
  }

  // The names of everything in the pack, sorted.
  get names(): {
    images: string[];
    frames: string[];
    groups: string[];
    fonts: string[];
    tilesets: string[];
    palettes: string[];
  } {
    const sorted = (m: Map<string, unknown>) => [...m.keys()].sort();
    return {
      images: sorted(this.images),
      frames: sorted(this.frameMap),
      groups: sorted(this.groupMap),
      fonts: sorted(this.fontMap),
      tilesets: sorted(this.tilesetMap),
      palettes: sorted(this.paletteMap),
    };
  }

  // An RGBA image; indexed() for an IndexedImage.
  image(name: string): Image2d {
    const img = this.get(this.images, name, 'image');
    if (img instanceof IndexedImage)
      throw new RangeError(`image "${name}" is indexed: use indexed("${name}")`);
    return img;
  }
  indexed(name: string): IndexedImage {
    const img = this.get(this.images, name, 'image');
    if (!(img instanceof IndexedImage))
      throw new RangeError(`image "${name}" is not indexed: use image("${name}")`);
    return img;
  }
  // The pack's palette of that name: one Palette, shared by every caller (change it in
  // present, from the game's state).
  palette(name: string): Palette {
    return this.get(this.paletteMap, name, 'palette');
  }
  frame(name: string): ImageFrame {
    return this.get(this.frameMap, name, 'frame');
  }
  group(name: string): ImageFrame[] {
    return this.get(this.groupMap, name, 'group');
  }
  font(name: string): BitmapFont {
    return this.get(this.fontMap, name, 'font');
  }
  tileset(name: string): Tileset {
    return this.get(this.tilesetMap, name, 'tileset');
  }

  private get<T>(map: Map<string, T>, name: string, what: string): T {
    const v = map.get(name);
    if (v === undefined) {
      const known = [...map.keys()].sort();
      const shown = known.slice(0, 12).join(', ') + (known.length > 12 ? ', ...' : '');
      throw new RangeError(
        `no ${what} "${name}" in the asset pack${known.length ? ` (it has ${shown})` : ''}`,
      );
    }
    return v;
  }
}

export { AssetPack, AssetPackData, PackFont, encodeAssetPack, PACK_MAGIC, PACK_VERSION };
