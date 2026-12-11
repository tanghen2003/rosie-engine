// StyleChecker: the style rules (Style.ts) for one Stage. The Stage asks it while commands
// are added (report, allows, drawAllowed, alphaRule, indexLimit), once per frame on the
// sorted list (frame: sprite limits, tile cells, scroll plane, palettes, clip) and on the
// finished picture (palette).
import {
  IndexedImage,
  Tileset,
  TILE_FLIP_X,
  TILE_FLIP_Y,
  TILE_FRONT,
  TILE_PALETTE,
} from './Image2d.js';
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
import { ImageCommand, TilemapCommand, Command, turnedBox } from './StageFrame.js';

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
    const { width: mw, height: mh, tiles, attrs } = c.map;
    const plane = new Int32Array(pw * ph).fill(-1);
    const block = k ? new Int16Array(bw * Math.ceil(ph / k)).fill(-1) : null;
    const mod = (v: number, m: number) => ((v % m) + m) % m;
    let clash = 0,
      mixed = 0;
    for (let y = clip.y0; y < clip.y1; y++) {
      const sx = c.scrollX + (c.lineX ? c.lineX[y]! : 0),
        sy = c.scrollY + (c.lineY ? c.lineY[y]! : 0);
      const cy = Math.floor((sy + y) / size),
        my = c.wrapY ? mod(cy, mh) : cy;
      for (let x = clip.x0; x < clip.x1;) {
        const wx = sx + x,
          cx = Math.floor(wx / size);
        x += size - mod(wx, size);
        const mx = c.wrapX ? mod(cx, mw) : cx;
        let v = 0,
          pal = -1;
        if (mx >= 0 && my >= 0 && mx < mw && my < mh) {
          const i = my * mw + mx,
            id = tiles[i]!,
            a = attrs[i]!;
          const hidden = (c.cells === 1 && a & TILE_FRONT) || (c.cells === 2 && !(a & TILE_FRONT));
          if (id && id <= count && !hidden) {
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
      }
    }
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

  // An affine map can show any cell: all are checked (maps up to 65536 cells).
  private checkAllCells(c: TilemapCommand, shown: Map<Tileset, Set<number>>): number[] {
    const { width: mw, height: mh } = c.map;
    if (mw * mh > 65536) return [];
    return this.checkCells(
      {
        ...c,
        affine: null,
        lineX: null,
        lineY: null,
        wrapX: false,
        wrapY: false,
        scrollX: 0,
        scrollY: 0,
        clip: { x0: 0, y0: 0, x1: mw * c.tileset.size, y1: mh * c.tileset.size },
      },
      shown,
    );
  }

  // The cell rules for the cells of a tilemap that show: colorsPerTile, subPalettes and
  // paletteBlock (indexed tilesets), and tileCount (adds the tiles shown to `shown`).
  // Returns the paletteBlock fixes: pairs of cell index and the block's palette number.
  private checkCells(c: TilemapCommand, shown: Map<Tileset, Set<number>>): number[] {
    if (c.affine) return this.checkAllCells(c, shown);
    const { size, columns, count } = c.tileset,
      img = c.tileset.image as IndexedImage,
      clip = c.clip;
    const fixes: number[] = [];
    if (clip.x0 >= clip.x1 || clip.y0 >= clip.y1) return fixes;
    const { width: mw, height: mh, tiles, attrs } = c.map;
    const indexed = !!c.colors;
    const sp = indexed ? this.style.subPalettes : undefined,
      cpt = indexed ? this.style.colorsPerTile : undefined,
      pb = indexed ? this.style.paletteBlock : undefined,
      pr = indexed ? this.style.paletteRanges?.tilemap : undefined;
    const fx = this.style.effects;
    const flipRule = fx && !fx.allowed.includes('tileFlip') ? fx : null;
    const countEmpty = !!this.style.tileCount?.countEmpty;
    let flips = 0,
      outside = 0;
    let ids: Set<number> | undefined;
    if (this.style.tileCount) {
      ids = shown.get(c.tileset);
      if (!ids) shown.set(c.tileset, (ids = new Set()));
    }
    // paletteBlock: a block is k x k cells; its palette is its first non-empty cell's.
    const k = pb ? Math.max(1, Math.floor(pb.size / size)) : 1;
    const blockPalette = (mx: number, my: number): number => {
      const bx = mx - (mx % k),
        by = my - (my % k);
      for (let y = by; y < Math.min(by + k, mh); y++)
        for (let x = bx; x < Math.min(bx + k, mw); x++)
          if (tiles[y * mw + x]) return attrs[y * mw + x]! & TILE_PALETTE;
      return 0;
    };
    let badBlock = 0;
    const base = Math.floor(c.offset / c.paletteSize);
    let badRun = 0,
      badTile = 0,
      largest = 0;
    // With per-line scroll, every cell some row could show.
    const range = (v: Int32Array | null): [number, number] => {
      if (!v) return [0, 0];
      let lo = Infinity,
        hi = -Infinity;
      for (let y = clip.y0; y < clip.y1; y++) {
        lo = Math.min(lo, v[y]!);
        hi = Math.max(hi, v[y]!);
      }
      return [lo, hi];
    };
    const [xl, xh] = range(c.lineX),
      [yl, yh] = range(c.lineY);
    const tx0 = Math.floor((clip.x0 + c.scrollX + xl) / size),
      tx1 = Math.min(Math.floor((clip.x1 - 1 + c.scrollX + xh) / size), tx0 + 2 * mw),
      ty0 = Math.floor((clip.y0 + c.scrollY + yl) / size),
      ty1 = Math.min(Math.floor((clip.y1 - 1 + c.scrollY + yh) / size), ty0 + 2 * mh);
    const seen = new Uint8Array(mw * mh);
    for (let ty = ty0; ty <= ty1; ty++) {
      const my = c.wrapY ? ((ty % mh) + mh) % mh : ty;
      if (my < 0 || my >= mh) continue;
      for (let tx = tx0; tx <= tx1; tx++) {
        const mx = c.wrapX ? ((tx % mw) + mw) % mw : tx;
        if (mx < 0 || mx >= mw) continue;
        const i = my * mw + mx,
          id = tiles[i]!,
          a = attrs[i]!;
        if (seen[i]) continue;
        seen[i] = 1;
        if (!id || id > count) {
          if (countEmpty) ids?.add(0);
          continue;
        }
        if ((c.cells === 1 && a & TILE_FRONT) || (c.cells === 2 && !(a & TILE_FRONT))) continue;
        ids?.add(id);
        let na = a;
        if (pb) {
          const want = blockPalette(mx, my);
          if ((a & TILE_PALETTE) !== want) {
            badBlock++;
            if (pb.mode === 'enforce') na = (na & ~TILE_PALETTE) | want;
          }
        }
        if (flipRule && a & (TILE_FLIP_X | TILE_FLIP_Y)) {
          flips++;
          if (flipRule.mode === 'enforce') na &= ~(TILE_FLIP_X | TILE_FLIP_Y);
        }
        if (na !== a) fixes.push(i, na);
        if (pr) {
          const p = na & TILE_PALETTE;
          const run = c.paletteCount
            ? ((base + p) % c.paletteCount) * c.paletteSize
            : c.offset + p * c.paletteSize;
          if (run < pr[0] || run + c.paletteSize - 1 > pr[1]) outside++;
        }
        if (sp && base + (a & TILE_PALETTE) >= sp.count) badRun++;
        if (cpt) {
          const t = id - 1;
          const m = img.maxIndex((t % columns) * size, Math.floor(t / columns) * size, size, size);
          if (m >= cpt.limit) {
            badTile++;
            largest = Math.max(largest, m);
          }
        }
      }
    }
    if (badRun)
      this.report(
        'subPalettes',
        `tile palette numbers past the style's ${sp!.count} runs`,
        undefined,
        undefined,
        badRun,
      );
    if (badTile) this.indexLimit(largest, undefined, undefined, badTile);
    if (flips)
      this.report(
        'effects',
        `tileFlip is not allowed (allowed: ${flipRule!.allowed.join(', ') || 'none'})`,
        undefined,
        undefined,
        flips,
      );
    if (outside)
      this.report(
        'paletteRanges',
        `tilemap colours outside ${pr![0]}..${pr![1]}`,
        undefined,
        undefined,
        outside,
      );
    if (badBlock)
      this.report(
        'paletteBlock',
        `cells whose palette differs from their ${pb!.size}x${pb!.size} block's`,
        undefined,
        undefined,
        badBlock,
      );
    return fixes;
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

export { StyleChecker };
