// StyleChecker: the style rules (Style.ts) for one Stage. The Stage asks it while commands
// are added (report, allows, drawAllowed, alphaRule, indexLimit), once per frame on the
// sorted list (frame: sprite limits, tile cells, scroll plane, palettes, clip) and on the
// finished picture (palette).
import { IndexedImage, Tileset, TILE_FLIP_X, TILE_FLIP_Y, TILE_PALETTE } from './Image2d.js';
import {
  Style,
  StyleEffect,
  StyleDraw,
  StyleRuleName,
  StyleViolation,
  PaletteMap,
  resolutionAllows,
  resolutionText,
  hex,
  nearestLevel,
} from './Style.js';
import { ImageCommand, TilemapCommand, Command, turnedBox, visibleCells } from './StageFrame.js';

class StyleChecker {
  // What broke a rule this frame, one per rule.
  found = new Map<StyleRuleName, StyleViolation>();
  private frameNo = 0;
  // The frame's commands, during frame().
  private list: Command[] = [];
  readonly paletteMap: PaletteMap | null;

  constructor(
    readonly style: Style,
    readonly width: number,
    readonly height: number,
  ) {
    this.paletteMap = style.palette ? new PaletteMap(style.palette.colors) : null;
  }

  // A new frame: forgets the violations; `frameNo` turns the spritesPerLine flicker.
  begin(frameNo: number): void {
    this.frameNo = frameNo;
    this.found = new Map();
    this.list = [];
  }

  // Once per frame, after the commands are sorted: the rules that need the whole list.
  // Rules that drop rows or change cells change the commands in place.
  frame(list: Command[]): void {
    this.list = list;
    const res = this.style.resolution;
    if (res && !resolutionAllows(res, this.width, this.height))
      this.report(
        'resolution',
        `the picture is ${this.width}x${this.height}, the style's ${resolutionText(res)}`,
      );
    const st = this.style;
    const dropped = st.spritesPerFrame ? this.spriteFrame() : null;
    if (st.spritesPerLine) this.spriteLines(dropped);
    if (
      st.colorsPerTile ||
      st.subPalettes ||
      st.paletteBlock ||
      st.tileCount ||
      st.paletteRanges?.tilemap ||
      (st.effects && !st.effects.allowed.includes('tileFlip'))
    ) {
      const shown = new Map<Tileset, Set<number>>();
      for (const c of this.list) {
        if (c.kind !== 'tilemap') continue;
        const fixes = this.checkCells(c, shown);
        if (fixes.length) {
          const attrs = c.map.attrs.slice();
          for (let k = 0; k < fixes.length; k += 2) attrs[fixes[k]!] = fixes[k + 1]!;
          c.map = { ...c.map, attrs };
        }
      }
      const tc = st.tileCount;
      if (tc)
        for (const ids of shown.values())
          if (ids.size > tc.limit)
            this.report(
              'tileCount',
              `${ids.size} different tiles of one tileset shown; the limit is ${tc.limit}`,
              undefined,
              undefined,
              ids.size - tc.limit,
            );
    }
    if (st.scrollPlane) for (const c of this.list) if (c.kind === 'tilemap') this.planeCheck(c);
    if (st.onePalette) this.onePaletteCheck();
    if (st.paletteRanges?.sprite) this.spriteRanges(st.paletteRanges.sprite);
    if (st.clip) this.clipCheck(st.clip.lefts);
  }

  // The colorsPerTile rule for art whose largest index is `largest`: the index limit to
  // draw with (256: none).
  indexLimit(largest: number, x?: number, y?: number, n = 1): number {
    const rule = this.style.colorsPerTile;
    if (!rule || largest < rule.limit) return 256;
    this.report(
      'colorsPerTile',
      `indexed art uses index ${largest}; the limit is ${rule.limit} colours`,
      x,
      y,
      n,
    );
    return rule.mode === 'enforce' ? rule.limit : 256;
  }

  // scrollPlane: the cells each row shows, at their place in the plane.
  private planeCheck(c: TilemapCommand): void {
    const rule = this.style.scrollPlane!,
      clip = c.clip;
    if (c.affine || clip.x0 >= clip.x1 || clip.y0 >= clip.y1) return;
    const { size, count } = c.tileset;
    const pw = Math.max(1, Math.floor(rule.width / size)),
      ph = Math.max(1, Math.floor(rule.height / size));
    const k = rule.block ? Math.max(1, Math.floor(rule.block / size)) : 0,
      bw = k ? Math.ceil(pw / k) : 0;
    const { tiles, attrs } = c.map;
    const plane = new Int32Array(pw * ph).fill(-1);
    const block = k ? new Int16Array(bw * Math.ceil(ph / k)).fill(-1) : null;
    const mod = (v: number, m: number) => ((v % m) + m) % m;
    let clash = 0,
      mixed = 0;
    visibleCells(c, (i, cx, cy) => {
      let v = 0,
        pal = -1;
      if (i >= 0) {
        const id = tiles[i]!,
          a = attrs[i]!;
        if (id && id <= count) {
          v = id * 4 + (a & TILE_FLIP_X ? 1 : 0) + (a & TILE_FLIP_Y ? 2 : 0);
          pal = a & TILE_PALETTE;
        }
      }
      const pcx = mod(cx, pw),
        pcy = mod(cy, ph),
        at = pcy * pw + pcx;
      if (plane[at]! < 0) plane[at] = v;
      else if (plane[at] !== v) clash++;
      if (block && pal >= 0) {
        const b = Math.floor(pcy / k) * bw + Math.floor(pcx / k);
        if (block[b]! < 0) block[b] = pal;
        else if (block[b] !== pal) mixed++;
      }
    });
    if (clash)
      this.report(
        'scrollPlane',
        `different cells shown at one place of the ${rule.width}x${rule.height} plane`,
        undefined,
        undefined,
        clash,
      );
    if (mixed)
      this.report(
        'scrollPlane',
        `two palettes in one ${rule.block}x${rule.block} block of the plane`,
        undefined,
        undefined,
        mixed,
      );
  }

  // onePalette: the colours of every indexed draw match the first one's.
  private onePaletteCheck(): void {
    let first: Uint32Array | null = null,
      differ = 0;
    for (const c of this.list) {
      if ((c.kind !== 'image' && c.kind !== 'tilemap') || !c.colors) continue;
      if (c.clip.x0 >= c.clip.x1 || c.clip.y0 >= c.clip.y1) continue;
      if (!first) first = c.colors;
      else if (c.colors !== first) {
        const n = Math.max(first.length, c.colors.length);
        for (let i = 0; i < n; i++)
          if ((first[i] ?? 0) !== (c.colors[i] ?? 0)) {
            differ++;
            break;
          }
      }
    }
    if (differ)
      this.report(
        'onePalette',
        'indexed draws with different colours',
        undefined,
        undefined,
        differ,
      );
  }

  // paletteRanges for sprites: the colours an indexed sprite's indices reach.
  private spriteRanges([lo, hi]: readonly [number, number]): void {
    let bad = 0,
      first: ImageCommand | null = null;
    for (const c of this.list) {
      if (c.kind !== 'image' || !c.sprite || !c.colors) continue;
      if (c.clip.x0 >= c.clip.x1 || c.clip.y0 >= c.clip.y1) continue;
      const f = c.frame,
        m = (f.image as IndexedImage).maxIndex(f.sx, f.sy, f.w, f.h);
      if (c.offset < lo || c.offset + Math.min(m, c.limit - 1) > hi) {
        bad++;
        first ??= c;
      }
    }
    if (first)
      this.report(
        'paletteRanges',
        `sprite colours outside ${lo}..${hi} (palette offset ${first.offset})`,
        first.x,
        first.y,
        bad,
      );
  }

  // clip: whole picture or right of one of `lefts`, one per kind (tilemaps, images).
  private clipCheck(lefts: readonly number[]): void {
    const W = this.width,
      H = this.height;
    const seen = { tilemap: -1, image: -1 };
    let bad = 0;
    for (const c of this.list) {
      const k = c.clip;
      if (k.x0 >= k.x1 || k.y0 >= k.y1) continue;
      const full = k.x0 === 0 && k.y0 === 0 && k.x1 === W && k.y1 === H;
      if (!full && !(k.y0 === 0 && k.y1 === H && k.x1 === W && lefts.includes(k.x0))) {
        bad++;
        continue;
      }
      if (c.kind !== 'tilemap' && c.kind !== 'image') continue;
      if (seen[c.kind] < 0) seen[c.kind] = k.x0;
      else if (seen[c.kind] !== k.x0) bad++;
    }
    if (bad)
      this.report(
        'clip',
        `clips other than the whole picture or right of ${lefts.join(' or ')}, one per kind`,
        undefined,
        undefined,
        bad,
      );
  }

  // spritesPerFrame: counts the images that show, front-most first; with enforce the
  // images past the limit are not drawn (every row skipped). Returns those.
  private spriteFrame(): Set<ImageCommand> {
    const rule = this.style.spritesPerFrame!;
    const out = new Set<ImageCommand>();
    let n = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i]!;
      if (c.kind !== 'image' || !c.sprite) continue;
      const s = this.span(c);
      if (!s || ++n <= rule.limit || rule.mode !== 'enforce') continue;
      c.skip = new Uint8Array(s[1] - s[0]).fill(1);
      c.skipFrom = s[0];
      out.add(c);
    }
    if (n > rule.limit)
      this.report(
        'spritesPerFrame',
        `${n} images on the picture; the limit is ${rule.limit}`,
        undefined,
        undefined,
        n - rule.limit,
      );
    return out;
  }

  // The cell rules for the cells of a tilemap that show (every cell of an affine one):
  // colorsPerTile, subPalettes and
  // paletteBlock (indexed tilesets), and tileCount (adds the tiles shown to `shown`).
  // Returns the paletteBlock fixes: pairs of cell index and the block's palette number.
  private checkCells(c: TilemapCommand, shown: Map<Tileset, Set<number>>): number[] {
    const s = this.cellScan(c, shown);
    if (!s) return [];
    const visit = (i: number): void => visitCell(s, i);
    if (c.affine) for (let i = 0; i < s.mw * s.mh; i++) visit(i);
    else visibleCells(c, visit);
    this.reportCells(s);
    return s.fixes;
  }

  // Sets up a checkCells pass: the cell rules that apply to this tilemap and zero counts.
  // Null when no cell shows, or when an affine map is too big to check.
  private cellScan(c: TilemapCommand, shown: Map<Tileset, Set<number>>): CellScan | null {
    const clip = c.clip;
    if (clip.x0 >= clip.x1 || clip.y0 >= clip.y1) return null;
    const { width: mw, height: mh } = c.map;
    // An affine map can show any cell: all of them count, up to a size worth checking.
    if (c.affine && mw * mh > 65536) return null;
    const st = this.style,
      indexed = !!c.colors;
    const pb = indexed ? st.paletteBlock : undefined;
    const fx = st.effects;
    let ids: Set<number> | undefined;
    if (st.tileCount) {
      ids = shown.get(c.tileset);
      if (!ids) shown.set(c.tileset, (ids = new Set()));
    }
    return {
      c,
      mw,
      mh,
      sp: indexed ? st.subPalettes : undefined,
      cpt: indexed ? st.colorsPerTile : undefined,
      pb,
      pr: indexed ? st.paletteRanges?.tilemap : undefined,
      flipRule: fx && !fx.allowed.includes('tileFlip') ? fx : null,
      countEmpty: !!st.tileCount?.countEmpty,
      ids,
      k: pb ? Math.max(1, Math.floor(pb.size / c.tileset.size)) : 1,
      base: Math.floor(c.offset / c.paletteSize),
      seen: new Uint8Array(mw * mh),
      fixes: [],
      flips: 0,
      outside: 0,
      badBlock: 0,
      badRun: 0,
      badTile: 0,
      largest: 0,
    };
  }

  // Reports what a checkCells pass counted, one violation per broken rule.
  private reportCells(s: CellScan): void {
    if (s.badRun)
      this.report(
        'subPalettes',
        `tile palette numbers past the style's ${s.sp!.count} runs`,
        undefined,
        undefined,
        s.badRun,
      );
    if (s.badTile) this.indexLimit(s.largest, undefined, undefined, s.badTile);
    if (s.flips)
      this.report(
        'effects',
        `tileFlip is not allowed (allowed: ${s.flipRule!.allowed.join(', ') || 'none'})`,
        undefined,
        undefined,
        s.flips,
      );
    if (s.outside)
      this.report(
        'paletteRanges',
        `tilemap colours outside ${s.pr![0]}..${s.pr![1]}`,
        undefined,
        undefined,
        s.outside,
      );
    if (s.badBlock)
      this.report(
        'paletteBlock',
        `cells whose palette differs from their ${s.pb!.size}x${s.pb!.size} block's`,
        undefined,
        undefined,
        s.badBlock,
      );
  }

  report(rule: StyleRuleName, message: string, x?: number, y?: number, n = 1): void {
    const v = this.found.get(rule);
    if (v) v.count += n;
    else this.found.set(rule, { rule, count: n, message, ...(x === undefined ? {} : { x, y }) });
  }

  alphaRule(a: number, x: number, y: number): number {
    const rule = this.style.alpha;
    if (!rule || rule.levels.includes(a)) return a;
    this.report('alpha', `alpha ${a}/16 (allowed: ${rule.levels.join(', ')})`, x, y);
    return rule.mode === 'enforce' ? nearestLevel(rule.levels, a) : a;
  }

  // Picture rows an image covers inside its clip, or null when it is outside the clip.
  span(c: ImageCommand): [number, number] | null {
    const clip = c.clip;
    const box =
      c.angle === 0 && c.scale === 256
        ? [c.x, c.x + c.frame.w, c.y, c.y + c.frame.h]
        : turnedBox(c);
    const x0 = box[0]!,
      x1 = box[1]!,
      y0 = Math.max(box[2]!, clip.y0),
      y1 = Math.min(box[3]!, clip.y1);
    if (y0 >= y1 || Math.max(x0, clip.x0) >= Math.min(x1, clip.x1)) return null;
    return [y0, y1];
  }

  // spritesPerLine: counts images per row, front-most first (rotated by the frame with
  // flicker), and marks the rows past the limit.
  private spriteLines(dropped: Set<ImageCommand> | null): void {
    const rule = this.style.spritesPerLine!;
    const sprites: [ImageCommand, number, number][] = [];
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i]!;
      if (c.kind !== 'image' || !c.sprite || dropped?.has(c)) continue;
      c.skip = null;
      const s = this.span(c);
      if (s) sprites.push([c, s[0], s[1]]);
    }
    const n = sprites.length;
    if (n === 0) return;
    const start = rule.flicker ? this.frameNo % n : 0;
    const count = new Uint16Array(this.height);
    let over = 0,
      firstRow = -1,
      most = 0;
    for (let k = 0; k < n; k++) {
      const [c, y0, y1] = sprites[(start + k) % n]!;
      for (let y = y0; y < y1; y++) {
        const m = ++count[y]!;
        if (m <= rule.limit) continue;
        if (m === rule.limit + 1) over++;
        if (firstRow < 0 || y < firstRow) firstRow = y;
        if (rule.mode === 'enforce') {
          if (!c.skip) {
            c.skip = new Uint8Array(y1 - y0);
            c.skipFrom = y0;
          }
          c.skip[y - y0] = 1;
        }
      }
    }
    if (over === 0) return;
    for (let y = 0; y < this.height; y++) most = Math.max(most, count[y]!);
    this.report(
      'spritesPerLine',
      `rows with more than ${rule.limit} images; first row ${firstRow}, most on one row ${most}`,
      0,
      firstRow,
      over,
    );
  }

  // The palette rule on a finished picture: reports pixels outside it and, with enforce,
  // moves them to the nearest colour.
  palette(px: Uint32Array): void {
    const pm = this.paletteMap!,
      mode = this.style.palette!.mode;
    let off = 0,
      first = -1,
      firstColor = 0;
    for (let i = 0; i < px.length; i++) {
      const c = px[i]!,
        m = pm.map(c);
      if (m === c) continue;
      if (first < 0) {
        first = i;
        firstColor = c;
      }
      off++;
      if (mode === 'enforce') px[i] = m;
    }
    if (off) {
      const x = first % this.width,
        y = (first / this.width) | 0;
      const was = mode === 'enforce' ? 'was' : 'is';
      this.report(
        'palette',
        `pixels outside the palette; first at (${x}, ${y}) ${was} ${hex(firstColor)}`,
        x,
        y,
        off,
      );
    }
  }

  // Whether a frame may use a kind of draw (the draws rule): reports one the style does
  // not allow; with enforce the caller does not draw it.
  drawAllowed(kind: StyleDraw, x?: number, y?: number): boolean {
    const rule = this.style.draws;
    if (!rule || rule.allowed.includes(kind)) return true;
    this.report(
      'draws',
      `${kind} is not allowed (allowed: ${rule.allowed.join(', ') || 'none'})`,
      x,
      y,
    );
    return rule.mode !== 'enforce';
  }

  // Whether a draw may use an effect (the effects rule): reports one the style does not
  // allow; with enforce the caller leaves it out. `used` is falsy when it is not used.
  allows(effect: StyleEffect, used: unknown): boolean {
    const rule = this.style.effects;
    if (!used || !rule || rule.allowed.includes(effect)) return true;
    this.report(
      'effects',
      `${effect} is not allowed (allowed: ${rule.allowed.join(', ') || 'none'})`,
    );
    return rule.mode !== 'enforce';
  }
}

// One checkCells pass over a tilemap: the cell rules that apply, the cells already
// visited, the paletteBlock fixes and the counts for each rule.
interface CellScan {
  readonly c: TilemapCommand;
  readonly mw: number;
  readonly mh: number;
  readonly sp: Style['subPalettes'];
  readonly cpt: Style['colorsPerTile'];
  readonly pb: Style['paletteBlock'];
  readonly pr: readonly [number, number] | undefined;
  readonly flipRule: NonNullable<Style['effects']> | null;
  readonly countEmpty: boolean;
  // tileCount: the tiles of this tileset shown so far.
  readonly ids: Set<number> | undefined;
  // paletteBlock: a block is k x k cells.
  readonly k: number;
  // The palette run the tilemap's colour offset starts at.
  readonly base: number;
  readonly seen: Uint8Array;
  readonly fixes: number[];
  flips: number;
  outside: number;
  badBlock: number;
  badRun: number;
  badTile: number;
  largest: number;
}

// paletteBlock: the palette of the block holding cell (mx, my), its first non-empty cell's.
function blockPalette(s: CellScan, mx: number, my: number): number {
  const { k, mw, mh } = s,
    { tiles, attrs } = s.c.map;
  const bx = mx - (mx % k),
    by = my - (my % k);
  for (let y = by; y < Math.min(by + k, mh); y++)
    for (let x = bx; x < Math.min(bx + k, mw); x++)
      if (tiles[y * mw + x]) return attrs[y * mw + x]! & TILE_PALETTE;
  return 0;
}

// Applies the cell rules to cell i (once per cell; negative i is off the map) and counts
// what breaks them. A cell whose attributes the enforce rules change goes in s.fixes.
function visitCell(s: CellScan, i: number): void {
  if (i < 0 || s.seen[i]) return;
  s.seen[i] = 1;
  const c = s.c,
    { size, columns, count } = c.tileset;
  const mx = i % s.mw,
    my = (i / s.mw) | 0,
    id = c.map.tiles[i]!,
    a = c.map.attrs[i]!;
  if (!id || id > count) {
    if (s.countEmpty) s.ids?.add(0);
    return;
  }
  s.ids?.add(id);
  let na = a;
  if (s.pb) {
    const want = blockPalette(s, mx, my);
    if ((a & TILE_PALETTE) !== want) {
      s.badBlock++;
      if (s.pb.mode === 'enforce') na = (na & ~TILE_PALETTE) | want;
    }
  }
  if (s.flipRule && a & (TILE_FLIP_X | TILE_FLIP_Y)) {
    s.flips++;
    if (s.flipRule.mode === 'enforce') na &= ~(TILE_FLIP_X | TILE_FLIP_Y);
  }
  if (na !== a) s.fixes.push(i, na);
  if (s.pr) {
    const p = na & TILE_PALETTE;
    const run = c.paletteCount
      ? ((s.base + p) % c.paletteCount) * c.paletteSize
      : c.offset + p * c.paletteSize;
    if (run < s.pr[0] || run + c.paletteSize - 1 > s.pr[1]) s.outside++;
  }
  if (s.sp && s.base + (a & TILE_PALETTE) >= s.sp.count) s.badRun++;
  if (s.cpt) {
    const t = id - 1,
      img = c.tileset.image as IndexedImage;
    const m = img.maxIndex((t % columns) * size, Math.floor(t / columns) * size, size, size);
    if (m >= s.cpt.limit) {
      s.badTile++;
      s.largest = Math.max(s.largest, m);
    }
  }
}

export { StyleChecker };
