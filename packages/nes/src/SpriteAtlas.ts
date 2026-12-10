import { GraphicPart, NesSpriteGraphics } from './GraphicsPrimitives.js';
import { NesOamEntry } from './OamMemory.js';
import { NesChrTileAtlas } from './ChrTileAtlas.js';
import { PPU_HEIGHT, PPU_MAX_HEIGHT, PPU_MAX_WIDTH } from './VirtualPpu.js';
import { LruCache } from '@rosie-engine/core';
// Runtime frame atlas from committed OAM parts; CHR is authoritative.
// One byte encodes palette group/color and background priority.
type IndexedFrame = {
  x: number;
  y: number;
  w: number;
  h: number;
  indices: Uint8Array;
  source?: string;
};
type FrameCell = Omit<IndexedFrame, 'x' | 'y'>;
class MetaspriteAtlas {
  private readonly cells = new Map<string, FrameCell>();
  hits = 0;
  misses = 0;
  constructor(
    private readonly tiles: NesChrTileAtlas,
    private readonly limit = 128,
  ) {}
  get size() {
    return this.cells.size;
  }
  frame(parts: readonly NesOamEntry[]): IndexedFrame | undefined {
    if (!parts.length) return;
    let x = 256,
      y = 256,
      right = 0,
      bottom = 0;
    for (const p of parts) {
      x = Math.min(x, p.x);
      y = Math.min(y, p.y + 1);
      right = Math.max(right, p.x + 8);
      bottom = Math.max(bottom, p.y + 9);
    }
    const w = right - x,
      h = bottom - y;
    if (w < 1 || h < 1 || w > 128 || h > 128) return;
    const key = parts
      .map((p) => [p.x - x, p.y + 1 - y, p.tile, p.attr, this.tiles.generation(p.tile)].join(','))
      .join(';');
    let cell = this.cells.get(key);
    if (cell) {
      this.hits++;
      this.cells.delete(key);
      this.cells.set(key, cell);
      return { x, y, ...cell };
    }
    this.misses++;
    const indices = new Uint8Array(w * h);
    for (let n = parts.length - 1; n >= 0; n--) {
      const p = parts[n]!;
      for (let yy = 0; yy < 8; yy++)
        for (let xx = 0; xx < 8; xx++) {
          const v = this.tiles.pixel(p.tile, xx, yy, p.attr);
          if (v)
            indices[(p.y + 1 - y + yy) * w + p.x - x + xx] =
              v | ((p.attr & 3) << 2) | (p.attr & 32);
        }
    }
    cell = { w, h, indices };
    this.cells.set(key, cell);
    if (this.cells.size > this.limit) this.cells.delete(this.cells.keys().next().value!);
    return { x, y, ...cell };
  }
}
// A source PNG frame is eligible only if committed geometry and all live
// CHR tile bytes match its recipe. Indexed colors are mapped at scanout.
type DirectSheetSpec = {
  name: string;
  stage: number;
  size: number[];
  uri: string;
  guards: Record<string, string>;
  background?: boolean;
  frames: { rect: number[]; parts: GraphicPart[] }[];
};
type DirectCell = {
  sheet: DirectSheetSpec;
  rect: number[];
  flip: boolean;
  tiles: number[];
  pixels?: Uint8Array;
  image: CanvasImageSource;
};
function directTileHex(chr: ArrayLike<number>, tile: number) {
  let result = '';
  for (let i = 0; i < 16; i++) result += (chr[tile * 16 + i] ?? 0).toString(16).padStart(2, '0');
  return result;
}
// Guards parsed once to bytes. A canonical guard (32 lowercase hex digits) is compared
// byte by byte; any other string keeps the original hex-string comparison, so results
// are identical to comparing directTileHex with the guard in every case.
type ParsedGuard = Uint8Array | string | null;
const guardBytes = new WeakMap<DirectSheetSpec, ParsedGuard[]>();
function parsedGuards(sheet: DirectSheetSpec) {
  let parsed = guardBytes.get(sheet);
  if (!parsed) {
    parsed = Array.from({ length: 256 }, (_, t): ParsedGuard => {
      const hex: unknown = sheet.guards[t];
      if (typeof hex !== 'string') return null;
      if (!/^[0-9a-f]{32}$/.test(hex)) return hex;
      return Uint8Array.from({ length: 16 }, (_, i) => parseInt(hex.slice(i * 2, i * 2 + 2), 16));
    });
    guardBytes.set(sheet, parsed);
  }
  return parsed;
}
function tileMatchesGuard(chr: ArrayLike<number>, tile: number, guard: ParsedGuard | undefined) {
  if (guard === null || guard === undefined) return false;
  if (typeof guard === 'string') return directTileHex(chr, tile) === guard;
  const off = tile * 16;
  // Values outside 0..255 never equal a parsed byte, as they never matched the hex form.
  for (let i = 0; i < 16; i++) if ((chr[off + i] ?? 0) !== guard[i]) return false;
  return true;
}
function directPartsKey(
  parts: { x: number; y: number; tile: number; attr: number }[],
  x: number,
  y: number,
) {
  return parts.map((p) => [p.x - x, p.y - y, p.tile, p.attr & 0xc3].join(',')).join(';');
}
class DirectSheetBank {
  private readonly cells = new Map<string, DirectCell[]>();
  private readonly background = new Map<string, { sheet: DirectSheetSpec; pixels: Uint8Array }>();
  hits = 0;
  misses = 0;
  bgHits = 0;
  loaded = 0;
  failed = 0;
  readonly usedRows: Record<string, number> = {};
  constructor(
    private readonly createCanvas: () => HTMLCanvasElement = () => document.createElement('canvas'),
  ) {}
  add(sheet: DirectSheetSpec, image: CanvasImageSource) {
    if (sheet.background) {
      const c = this.createCanvas();
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d')!;
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(image, 0, 0);
      const data = ctx.getImageData(0, 0, 128, 128).data;
      const pixels = new Uint8Array(128 * 128);
      for (let i = 0; i < pixels.length; i++) pixels[i] = data[i * 4]!;
      this.background.set(sheet.name, { sheet, pixels });
    } else
      for (const f of sheet.frames) {
        if (!f.parts.length || f.parts.some((p) => p.attr & 32)) continue;
        const [, , w, h] = f.rect as [number, number, number, number];
        if (w > 128 || h > 128) continue;
        const ox = Math.min(...f.parts.map((p) => p.dx)),
          oy = Math.min(...f.parts.map((p) => p.dy));
        const tiles = [...new Set(f.parts.map((p) => p.tile))];
        for (const flip of [false, true]) {
          const parts = f.parts.map((p) => ({
            x: flip ? w - (p.dx - ox) - 8 : p.dx - ox,
            y: p.dy - oy,
            tile: p.tile,
            attr: p.attr ^ (flip ? 64 : 0),
          }));
          const key = directPartsKey(parts, 0, 0),
            list = this.cells.get(key) ?? [];
          list.push({ sheet, rect: f.rect, flip, tiles, image });
          this.cells.set(key, list);
        }
      }
    this.loaded++;
  }
  private crop(cell: DirectCell) {
    if (cell.pixels) return cell.pixels;
    const [sx, sy, w, h] = cell.rect as [number, number, number, number],
      c = this.createCanvas();
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(cell.image, sx, sy, w, h, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data,
      pixels = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const p = (y * w + (cell.flip ? w - 1 - x : x)) * 4;
        pixels[y * w + x] = rgba[p + 3] ? rgba[p]! : 0;
      }
    cell.pixels = pixels;
    return pixels;
  }
  frame(parts: readonly NesOamEntry[], chr: ArrayLike<number>): IndexedFrame | undefined {
    if (!parts.length) return;
    const priority = parts[0]!.attr & 32;
    if (parts.some((p) => (p.attr & 32) !== priority)) {
      this.misses++;
      return;
    }
    const x = Math.min(...parts.map((p) => p.x)),
      y = Math.min(...parts.map((p) => p.y)) + 1,
      key = directPartsKey([...parts], x, y - 1);
    for (const cell of this.cells.get(key) ?? []) {
      const guards = parsedGuards(cell.sheet);
      if (!cell.tiles.every((t) => tileMatchesGuard(chr, t, guards[t]))) continue;
      try {
        const pixels = this.crop(cell),
          [, , w, h] = cell.rect as [number, number, number, number];
        this.hits++;
        return {
          x,
          y,
          w,
          h,
          source: cell.sheet.name,
          indices: priority ? pixels.map((v) => (v ? v | 32 : 0)) : pixels,
        };
      } catch {
        this.failed++;
        break;
      }
    }
    this.misses++;
    return;
  }
  backgroundReader(chr: ArrayLike<number>) {
    for (const { sheet, pixels } of this.background.values()) {
      if (chr.length !== 4096) continue;
      const guards = parsedGuards(sheet);
      let all = true;
      for (let t = 0; t < 256 && all; t++) all = tileMatchesGuard(chr, t, guards[t]);
      if (!all) continue;
      this.bgHits++;
      return (tile: number, x: number, y: number) =>
        pixels[((tile >> 4) * 8 + y) * 128 + (tile & 15) * 8 + x]!;
    }
    return backgroundAtlasReader(chr);
  }
  stats() {
    return {
      loaded: this.loaded,
      failed: this.failed,
      hits: this.hits,
      misses: this.misses,
      bgHits: this.bgHits,
      usedRows: { ...this.usedRows },
    };
  }
}
// Cache image promises by URL across stage banks. Failed requests are evicted; banks retain
// independent mutable state. Bounded so images of stages left long ago can be released.
const DIRECT_IMAGE_CACHE_LIMIT = 64;
const directImageCache = new LruCache<string, Promise<HTMLImageElement>>(DIRECT_IMAGE_CACHE_LIMIT);
function loadDirectSheetImage(
  uri: string,
  load: (uri: string) => Promise<HTMLImageElement> = loadImage,
) {
  let pending = directImageCache.get(uri);
  if (!pending) {
    const request = load(uri).catch((error) => {
      if (directImageCache.get(uri) === request) directImageCache.delete(uri);
      throw error;
    });
    pending = request;
    directImageCache.set(uri, pending);
  }
  return pending;
}
function loadImage(uri: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = uri;
  });
}
// For callers that change stage sets or run tests: release cached images or change the bound.
function clearDirectImageCache() {
  directImageCache.clear();
}
function setDirectImageCacheLimit(limit: number) {
  directImageCache.resize(limit);
}
async function loadDirectSheetBank(catalog: readonly DirectSheetSpec[], stage: number) {
  const bank = new DirectSheetBank();
  await Promise.all(
    catalog
      .filter((s) => s.stage === -1 || s.stage === stage)
      .map(async (s) => {
        try {
          const im = await loadDirectSheetImage(s.uri);
          bank.add(s, im);
        } catch {
          bank.failed++;
        }
      }),
  );
  return bank;
}
// All sprite classes share the same OAM groups. A flattened group row is
// eligible only when ALL intersecting OAM entries are selected. Otherwise
// use tiles; invisible entries still consume scanline slots.
class SpriteRenderer {
  private readonly atlas = new NesChrTileAtlas();
  private readonly frames = new MetaspriteAtlas(this.atlas);
  // Sized for the biggest picture; a frame is bg.length / height pixels wide.
  private readonly occupied = new Uint8Array(PPU_MAX_WIDTH);
  // Per-row buckets reused across frames to avoid per-frame allocation.
  private readonly rows: { group: unknown; active: NesOamEntry[] }[][] = Array.from(
    { length: PPU_MAX_HEIGHT },
    () => [],
  );
  private readonly scratch: NesOamEntry[][] = Array.from({ length: PPU_MAX_HEIGHT }, () => []);
  private readonly touched: number[] = [];
  frameRows = 0;
  fallbackRows = 0;
  get decodedTiles() {
    return this.atlas.decodedTiles;
  }
  get frameHits() {
    return this.frames.hits;
  }
  get frameMisses() {
    return this.frames.misses;
  }
  get cachedFrames() {
    return this.frames.size;
  }
  render(
    entries: readonly NesOamEntry[],
    graphics: NesSpriteGraphics,
    bg: Uint8Array,
    out: Uint8ClampedArray,
    direct?: DirectSheetBank,
    height = PPU_HEIGHT,
  ) {
    const width = bg.length / height;
    if (!Number.isInteger(height) || height < 1 || height > PPU_MAX_HEIGHT)
      throw new RangeError(`height ${height}`);
    if (!Number.isInteger(width) || width < 1 || width > PPU_MAX_WIDTH)
      throw new RangeError(`background is ${bg.length} pixels, not width x ${height}`);
    for (const e of entries) this.atlas.prepare(graphics.chr, e.tile);
    const groups: { parts: NesOamEntry[]; frame?: IndexedFrame }[] = [];
    for (const e of entries) {
      const g = groups[groups.length - 1];
      if (g && g.parts[0]!.slot === e.slot) g.parts.push(e);
      else groups.push({ parts: [e] });
    }
    for (const g of groups)
      g.frame =
        direct?.frame(g.parts, graphics.chr) ??
        (g.parts.length > 1 ? this.frames.frame(g.parts) : undefined);
    type Group = (typeof groups)[number];
    const rows = this.rows,
      scratch = this.scratch,
      touched = this.touched;
    for (let y = 0; y < height; y++) rows[y]!.length = 0;
    for (const group of groups) {
      touched.length = 0;
      for (const e of group.parts)
        for (let y = Math.max(0, e.y + 1); y < Math.min(height, e.y + 9); y++) {
          const bucket = scratch[y]!;
          if (!bucket.length) touched.push(y);
          bucket.push(e);
        }
      for (const y of touched) {
        const bucket = scratch[y]!;
        rows[y]!.push({ group, active: bucket.slice() });
        bucket.length = 0;
      }
    }
    const colors = Array.from({ length: 16 }, (_, i) => graphics.spriteRGB(i >> 2, i & 3));
    const occupied = this.occupied;
    out.fill(0);
    let y = 0;
    const put = (x: number, v: number) => {
      if (x < 0 || x >= width || !v || occupied[x]) return;
      occupied[x] = 1;
      const p = y * width + x;
      if (v & 32 && bg[p]) return;
      const c = colors[v & 15]!,
        off = p * 4;
      out[off] = c[0]!;
      out[off + 1] = c[1]!;
      out[off + 2] = c[2]!;
      out[off + 3] = 255;
    };
    for (y = 0; y < height; y++) {
      const row = rows[y]!;
      if (!row.length) continue;
      occupied.fill(0, 0, width);
      let count = 0;
      for (const { group: g, active } of row as { group: Group; active: NesOamEntry[] }[]) {
        const available = 8 - count,
          selected = Math.min(available, active.length);
        count += selected;
        const f = g.frame;
        if (f && selected === active.length) {
          this.frameRows++;
          if (f.source && direct) direct.usedRows[f.source] = (direct.usedRows[f.source] ?? 0) + 1;
          const off = (y - f.y) * f.w;
          for (let x = 0; x < f.w; x++) put(f.x + x, f.indices[off + x]!);
        } else {
          this.fallbackRows++;
          for (let j = 0; j < selected; j++) {
            const e = active[j]!;
            for (let x = 0; x < 8; x++) {
              const v = this.atlas.pixel(e.tile, x, y - e.y - 1, e.attr);
              if (v) put(e.x + x, v | ((e.attr & 3) << 2) | (e.attr & 32));
            }
          }
        }
        if (count === 8) break;
      }
    }
  }
  partsRGBA(
    parts: GraphicPart[],
    g: NesSpriteGraphics,
    ox: number,
    oy: number,
    w: number,
    h: number,
    out: Uint8ClampedArray,
  ) {
    out.fill(0);
    for (const p of parts) this.atlas.prepare(g.chr, p.tile);
    for (let j = parts.length - 1; j >= 0; j--) {
      const p = parts[j]!;
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++) {
          const v = this.atlas.pixel(p.tile, x, y, p.attr),
            dx = p.dx - ox + x,
            dy = p.dy - oy + y;
          if (!v || dx < 0 || dx >= w || dy < 0 || dy >= h) continue;
          const c = g.spriteRGB(p.attr, v),
            off = (dy * w + dx) * 4;
          out[off] = c[0]!;
          out[off + 1] = c[1]!;
          out[off + 2] = c[2]!;
          out[off + 3] = 255;
        }
    }
  }
}
const atlasRenderers = new WeakMap<NesSpriteGraphics, SpriteRenderer>();
function getSpriteRenderer(graphics: NesSpriteGraphics) {
  let renderer = atlasRenderers.get(graphics);
  if (!renderer) {
    renderer = new SpriteRenderer();
    atlasRenderers.set(graphics, renderer);
  }
  return renderer;
}
function rasterAtlasOam(
  entries: readonly NesOamEntry[],
  graphics: NesSpriteGraphics,
  bg: Uint8Array,
  out: Uint8ClampedArray,
  direct?: DirectSheetBank,
  height = PPU_HEIGHT,
) {
  getSpriteRenderer(graphics).render(entries, graphics, bg, out, direct, height);
}
function rasterAtlasParts(
  parts: GraphicPart[],
  graphics: NesSpriteGraphics,
  ox: number,
  oy: number,
  w: number,
  h: number,
  out: Uint8ClampedArray,
) {
  getSpriteRenderer(graphics).partsRGBA(parts, graphics, ox, oy, w, h, out);
}
const bgAtlases = new WeakMap<object, NesChrTileAtlas>();
function backgroundAtlasReader(chr: ArrayLike<number>) {
  let atlas = bgAtlases.get(chr as object);
  if (!atlas) {
    atlas = new NesChrTileAtlas();
    bgAtlases.set(chr as object, atlas);
  }
  for (let tile = 0; tile < 256; tile++) atlas.prepare(chr, tile);
  return (tile: number, x: number, y: number) => atlas!.pixel(tile, x, y, 0);
}
// Whole-frame PNG sheet helper for isolated previews, not OAM replacement.
type PlayerAtlasFrame = {
  rect: readonly number[];
  origin: readonly number[];
  flippedOrigin: readonly number[];
  blank: boolean;
};
function drawPlayerAtlasFrame(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  frame: PlayerAtlasFrame,
  x: number,
  y: number,
  flip = false,
) {
  if (frame.blank) return;
  const [sx, sy, w, h] = frame.rect as [number, number, number, number],
    [ox, oy] = (flip ? frame.flippedOrigin : frame.origin) as [number, number];
  ctx.save();
  try {
    ctx.imageSmoothingEnabled = false;
    ctx.translate(x + ox + (flip ? w : 0), y + oy);
    if (flip) ctx.scale(-1, 1);
    ctx.drawImage(image, sx, sy, w, h, 0, 0, w, h);
  } finally {
    ctx.restore();
  }
}
export {
  directTileHex,
  loadDirectSheetImage,
  clearDirectImageCache,
  setDirectImageCacheLimit,
  DirectSheetSpec,
  DirectSheetBank,
  loadDirectSheetBank,
  MetaspriteAtlas,
  SpriteRenderer,
  rasterAtlasOam,
  rasterAtlasParts,
  backgroundAtlasReader,
  PlayerAtlasFrame,
  drawPlayerAtlasFrame,
};
