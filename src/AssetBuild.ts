// Building an asset pack from PNG files and a spec, with style checks that say which image
// and which place break a rule. Pure: the caller reads the files (`readFile`), so this runs
// in Node build scripts (see the rosie-pack command), in tests, or in a browser tool.
//
//   {
//     "style": { "colorsPerSprite": 3, "tileSize": 8, "alpha": "binary" },
//     "images": {
//       "hero":  { "file": "art/hero.png", "frames": { "width": 16, "height": 16,
//                  "names": ["idle", "run1", "run2"] } },
//       "ground": { "file": "art/ground.png", "tileset": 8 },
//       "small": { "file": "art/font.png", "font": { "width": 8, "height": 8,
//                  "chars": " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789" } },
//       "title": { "file": "art/title.png", "style": false },
//       "fish":  { "file": "art/fish.png", "indexed": "sea" }
//     },
//     "palettes": { "sea": ["transparent", "#102040", "#2060a0", "#80c0ff"] }
//   }
//
// Each image becomes one Image2d. With `frames`, its grid cells become frames named
// "<image>/<name>" (names default to 0, 1, 2 ...) and the group "<image>" lists them in
// order; without, the whole image is the frame "<image>". `tileset` makes a tileset and
// `font` a BitmapFont, both named like the image. `indexed` names a palette of the spec:
// the image is stored as indices into it (an IndexedImage whose own palette it is), so a
// game can recolour it at run time; every visible colour must be in the palette, and
// transparent pixels become index 0. Palettes ("#rrggbb" or "transparent") go into the
// pack by name.
//
// Style rules (spec-wide `style`, overridden per image, `false` to skip an image) are
// checked per frame, tile or glyph:
//   colorsPerSprite  at most this many colours, transparent pixels not counted
//   tileSize         frame, tile and glyph sizes are multiples of this
//   alpha            "binary": every pixel fully transparent or fully opaque
//   palette          every visible pixel is one of these "#rrggbb" colours
// Problems are returned, not thrown: the caller decides whether they fail the build.
import { Image2d, IndexedImage, Palette } from './Image2d.js';
import { imageFromPng } from './Png.js';
import { AssetPackData, encodeAssetPack } from './AssetPack.js';

type StyleRules = {
  colorsPerSprite?: number;
  tileSize?: number;
  alpha?: 'any' | 'binary';
  palette?: string[];
};

type ImageSpec = {
  file: string;
  frames?: { width: number; height: number; names?: string[]; count?: number };
  tileset?: number;
  font?: { width: number; height: number; chars: string; advance?: number; lineHeight?: number };
  indexed?: string;
  style?: StyleRules | false;
};

type AssetSpec = {
  style?: StyleRules;
  images: Record<string, ImageSpec>;
  palettes?: Record<string, string[]>;
};

// A spec palette's colours as packed RGBA ("transparent" is 0).
function specPalette(name: string, list: string[]): number[] {
  if (!Array.isArray(list) || list.length === 0 || list.length > 256)
    throw new RangeError(`palette "${name}": 1 to 256 colours`);
  return list.map((s) => {
    if (s === 'transparent') return 0;
    const m = /^#([0-9a-fA-F]{6})$/.exec(s);
    if (!m)
      throw new RangeError(`palette "${name}" colour "${s}": must be "#rrggbb" or "transparent"`);
    const v = parseInt(m[1]!, 16);
    return ((v >> 16) | (v & 0xff00) | ((v & 255) << 16) | 0xff000000) >>> 0;
  });
}

type StyleRule = 'colorsPerSprite' | 'tileSize' | 'alpha' | 'palette';
type StyleProblem = {
  image: string;
  file: string;
  // What was checked: "frame run1", "tile 12", "glyph 'A'" or "whole image".
  region: string;
  // The region in the image, and for pixel rules the first offending pixel.
  x: number;
  y: number;
  w: number;
  h: number;
  rule: StyleRule;
  message: string;
};

type Region = { label: string; x: number; y: number; w: number; h: number };

const hex = (c: number) =>
  '#' +
  [c & 255, (c >>> 8) & 255, (c >>> 16) & 255].map((v) => v.toString(16).padStart(2, '0')).join('');

function parsePalette(list: string[]): Set<number> {
  const out = new Set<number>();
  for (const s of list) {
    const m = /^#([0-9a-fA-F]{6})$/.exec(s);
    if (!m) throw new RangeError(`palette colour "${s}": must be "#rrggbb"`);
    const v = parseInt(m[1]!, 16);
    out.add(((v >> 16) | (v & 0xff00) | ((v & 255) << 16)) >>> 0);
  }
  return out;
}

// Style problems of `regions` of one image.
function checkStyle(
  image: Image2d,
  regions: Region[],
  rules: StyleRules,
  where: { image: string; file: string },
): StyleProblem[] {
  const problems: StyleProblem[] = [];
  const palette = rules.palette ? parsePalette(rules.palette) : null;
  for (const r of regions) {
    const report = (rule: StyleRule, message: string, x = r.x, y = r.y) =>
      problems.push({
        ...where,
        region: r.label,
        x,
        y,
        w: r.w,
        h: r.h,
        rule,
        message: `${where.file}: ${r.label} (x ${r.x}, y ${r.y}, ${r.w}x${r.h}): ${message}`,
      });
    if (rules.tileSize && (r.w % rules.tileSize || r.h % rules.tileSize))
      report(
        'tileSize',
        `size ${r.w}x${r.h} is not a multiple of the ${rules.tileSize}-pixel tile`,
      );
    const colors = new Set<number>();
    let alphaAt: [number, number] | null = null,
      paletteAt: [number, number, number] | null = null;
    for (let y = r.y; y < r.y + r.h; y++)
      for (let x = r.x; x < r.x + r.w; x++) {
        const p = image.pixels[y * image.width + x]!,
          a = p >>> 24;
        if (a === 0) continue;
        colors.add(p);
        if (a !== 255 && !alphaAt) alphaAt = [x, y];
        if (palette && !paletteAt && !palette.has((p & 0xffffff) >>> 0)) paletteAt = [x, y, p];
      }
    if (rules.colorsPerSprite !== undefined && colors.size > rules.colorsPerSprite)
      report(
        'colorsPerSprite',
        `${colors.size} colours, the limit is ${rules.colorsPerSprite} (transparent not counted)`,
      );
    if (rules.alpha === 'binary' && alphaAt)
      report(
        'alpha',
        `half-transparent pixel at (${alphaAt[0]}, ${alphaAt[1]}); only fully transparent or opaque pixels are allowed`,
        ...alphaAt,
      );
    if (paletteAt)
      report(
        'palette',
        `colour ${hex(paletteAt[2])} at (${paletteAt[0]}, ${paletteAt[1]}) is not in the palette`,
        paletteAt[0],
        paletteAt[1],
      );
  }
  return problems;
}

function buildAssetPack(
  spec: AssetSpec,
  readFile: (path: string) => Uint8Array,
): { bytes: Uint8Array; data: AssetPackData; problems: StyleProblem[] } {
  const data: AssetPackData = { images: {}, frames: {}, groups: {}, fonts: {}, tilesets: {} };
  const problems: StyleProblem[] = [];
  const palettes: Record<string, number[]> = {};
  for (const [n, list] of Object.entries(spec.palettes ?? {})) palettes[n] = specPalette(n, list);
  if (spec.palettes) data.palettes = palettes;
  for (const [name, s] of Object.entries(spec.images)) {
    if (name.includes('/')) throw new RangeError(`image name "${name}": "/" separates frame names`);
    const kinds = [s.frames, s.tileset, s.font].filter((k) => k !== undefined).length;
    if (kinds > 1) throw new RangeError(`image "${name}": use one of frames, tileset or font`);
    let image: Image2d;
    try {
      image = imageFromPng(readFile(s.file));
    } catch (e) {
      throw new Error(`image "${name}" (${s.file}): ${(e as Error).message}`);
    }
    if (s.indexed !== undefined) {
      const colors = palettes[s.indexed];
      if (!colors) throw new RangeError(`image "${name}": no palette "${s.indexed}" in the spec`);
      if (s.font) throw new RangeError(`image "${name}": a font cannot be indexed`);
      try {
        data.images[name] = IndexedImage.fromImage(image, new Palette(colors));
      } catch (e) {
        throw new Error(`image "${name}" (${s.file}): ${(e as Error).message}`);
      }
    } else data.images[name] = image;
    const regions: Region[] = [];
    if (s.frames) {
      const cells = image.frames(s.frames.width, s.frames.height);
      const n = s.frames.names?.length ?? s.frames.count ?? cells.length;
      if (n > cells.length)
        throw new RangeError(
          `image "${name}": ${n} frames, but ${s.file} has room for ${cells.length}`,
        );
      const list: string[] = [];
      for (let i = 0; i < n; i++) {
        const label: string = s.frames.names?.[i] ?? String(i);
        const full = `${name}/${label}`;
        if (data.frames[full])
          throw new RangeError(`image "${name}": frame name "${label}" is used twice`);
        const c = cells[i]!;
        data.frames[full] = { image: name, sx: c.sx, sy: c.sy, w: c.w, h: c.h };
        list.push(full);
        regions.push({ label: `frame ${label}`, x: c.sx, y: c.sy, w: c.w, h: c.h });
      }
      data.groups[name] = list;
    } else {
      data.frames[name] = { image: name, sx: 0, sy: 0, w: image.width, h: image.height };
      if (s.tileset !== undefined) {
        data.tilesets[name] = { image: name, size: s.tileset };
        const columns = Math.floor(image.width / s.tileset);
        const count = columns * Math.floor(image.height / s.tileset);
        for (let t = 0; t < count; t++)
          regions.push({
            label: `tile ${t}`,
            x: (t % columns) * s.tileset,
            y: Math.floor(t / columns) * s.tileset,
            w: s.tileset,
            h: s.tileset,
          });
      } else if (s.font) {
        data.fonts[name] = { image: name, ...s.font };
        const cells = image.frames(s.font.width, s.font.height);
        Array.from(s.font.chars).forEach((ch, i) => {
          const c = cells[i];
          if (c) regions.push({ label: `glyph '${ch}'`, x: c.sx, y: c.sy, w: c.w, h: c.h });
        });
      } else regions.push({ label: 'whole image', x: 0, y: 0, w: image.width, h: image.height });
    }
    if (s.style !== false) {
      const rules = { ...spec.style, ...s.style };
      problems.push(...checkStyle(image, regions, rules, { image: name, file: s.file }));
    }
  }
  return { bytes: encodeAssetPack(data), data, problems };
}

export { buildAssetPack, checkStyle, AssetSpec, ImageSpec, StyleRules, StyleRule, StyleProblem };
