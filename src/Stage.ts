// Stage: an immediate-mode 2D picture, drawn in software the same on every engine.
//
// A game's `present` starts each frame with `begin(background)` and then adds drawing
// commands; the host calls `render()` (RasterOutput) for the RGBA picture. Nothing is kept
// from one frame to the next, so a Stage needs no snapshot: ReplaySession's rewind and
// loadState, and RollbackSession, present again after going back. (GameHarness.rewindTo on
// its own does not present: present once yourself after it.)
//
//   present(state, events, stage) {
//     stage.begin(rgba(16, 20, 40));
//     stage.view(state.camera.x, state.camera.y);        // world coordinates from here
//     stage.tilemap(sky, skyMap, { parallax: 64 });        // a quarter of the camera's speed
//     stage.tilemap(ground, state.map, { wrap: false });
//     for (const e of state.enemies)
//       if (stage.visible(e.x, e.y, 16, 16)) stage.image(enemyFrames[e.anim], e.x, e.y);
//     stage.view();                                        // back to screen coordinates
//     stage.text(font, `SCORE ${state.score}`, 8, 8, { layer: 10 });
//   }
//
// Drawing order: by `layer` (smaller first), then in the order the commands were added.
// Every number is an integer, and all maths is integer (rotation uses fixedSin / fixedCos
// with 16.16 steps), so the same commands give the same bytes everywhere: golden picture
// tests can compare hashes.
//
// Drawing options, composite and windows: see StageOptions.ts.
// Style rules (Style.ts) make the Stage follow a console's look: `new Stage(256, 240,
// STYLE_NES)` (presets from @rosie-engine/nes/render2d or snes/render2d); after render, `violations` lists what broke a rule this frame.
// `clip(x, y, w, h)` limits the commands added after it (screen coordinates); `clip()` resets
// it. `view(x, y)` makes the commands added after it take world coordinates: (x, y) is the
// world point at the picture's top-left (a camera position, see Camera2d); `view()` goes
// back to screen coordinates. `visible(x, y, w, h)` says whether a world rectangle would
// show, for skipping objects off screen. begin() resets both.
import { RasterOutput } from '@rosie-engine/core';
import { Image2d, ImageFrame, IndexedImage, Tileset, TileMap, checkInt } from './Image2d.js';
import { BitmapFont } from './BitmapFont.js';
import {
  Style,
  StyleViolation,
  checkStyleRules,
  resolutionAllows,
  resolutionText,
} from './Style.js';
import {
  STAGE_MAX_WIDTH,
  STAGE_MAX_HEIGHT,
  CompositeState,
  RowColors,
  Clip,
  Common,
  ImageCommand,
  TilemapCommand,
  Command,
  StageFrame,
  lutFor,
  color,
} from './StageFrame.js';
import {
  COORD_LIMIT,
  LAYER_LIMIT,
  checkWindow,
  rowColors,
  coord,
  alpha16,
  perRow,
  checkAffine,
  checkComposite,
  windowRows,
  wrapAxes,
  LayerOption,
  WindowSpan,
  CompositeOptions,
  ImageOptions,
  TextOptions,
  OutputOptions,
  ShapeOptions,
  TilemapOptions,
} from './StageOptions.js';
import { StyleChecker } from './StyleChecker.js';
import { SoftwareRenderer } from './SoftwareRenderer.js';

class Stage implements RasterOutput {
  private list: Command[] = [];
  private background = 0xff000000;
  private clipRect: Clip;
  private readonly style: Style;
  private readonly rules: StyleChecker;
  private readonly renderer: SoftwareRenderer;
  private viewX = 0;
  private viewY = 0;
  private open = false;
  private prepared = false;
  private bgLines: Uint32Array | null = null;
  private comp: CompositeState | null = null;
  private spans: Int32Array | null = null;
  // Something this frame needs the software renderer (see StageFrame.software).
  private software = false;
  // A copy of each output()'s picture, kept between frames.
  private readonly outputs = new WeakMap<RasterOutput, Image2d>();
  private dirty = true;
  // The maps tilemap() drew this frame (backgroundLayers).
  private layerMaps = new Set<TileMap>();
  // The size of the frame's first sprite (spriteSizes oneSize).
  private spriteSize: string | null = null;

  constructor(
    readonly width: number,
    readonly height: number,
    style: Style = {},
  ) {
    checkInt(width, 'stage width', 1, STAGE_MAX_WIDTH);
    checkInt(height, 'stage height', 1, STAGE_MAX_HEIGHT);
    this.style = checkStyleRules(style);
    const res = style.resolution;
    if (res?.mode === 'enforce' && !resolutionAllows(res, width, height))
      throw new RangeError(
        `the style's resolution is ${resolutionText(res)}, not ${width}x${height}`,
      );
    this.rules = new StyleChecker(this.style, width, height);
    this.renderer = new SoftwareRenderer(width, height);
    this.clipRect = { x0: 0, y0: 0, x1: width, y1: height };
  }

  // Commands added since begin().
  get commands(): number {
    return this.list.length;
  }

  // Starts a frame: forgets the previous frame's commands and resets the clip. The
  // background fills the picture before any command (opaque; its alpha is ignored).
  // `frame` (the game's frame number) turns the spritesPerLine flicker.
  begin(background = 0xff000000, frame = 0): void {
    this.background = (color(background) | 0xff000000) >>> 0;
    this.rules.begin(checkInt(frame, 'frame', 0, Number.MAX_SAFE_INTEGER));
    this.list = [];
    this.clipRect = { x0: 0, y0: 0, x1: this.width, y1: this.height };
    this.viewX = this.viewY = 0;
    this.open = true;
    this.prepared = false;
    this.bgLines = null;
    this.software = false;
    this.comp = null;
    this.spans = null;
    this.layerMaps = new Set();
    this.spriteSize = null;
    this.dirty = true;
  }

  // Limits the commands added after it to (x, y, w, h), inside the picture; no arguments
  // reset it to the whole picture.
  clip(x?: number, y?: number, w?: number, h?: number): void {
    this.check();
    if (x === undefined) {
      this.clipRect = { x0: 0, y0: 0, x1: this.width, y1: this.height };
      return;
    }
    coord(x, 'clip x');
    coord(y ?? NaN, 'clip y');
    checkInt(w ?? NaN, 'clip width', 0, COORD_LIMIT);
    checkInt(h ?? NaN, 'clip height', 0, COORD_LIMIT);
    this.clipRect = {
      x0: Math.max(x, 0),
      y0: Math.max(y!, 0),
      x1: Math.max(Math.min(x + w!, this.width), 0),
      y1: Math.max(Math.min(y! + h!, this.height), 0),
    };
  }

  // World coordinates for the commands added after it: (x, y) is the world point at the
  // picture's top-left. No arguments: screen coordinates again.
  view(x = 0, y = 0): void {
    this.check();
    this.viewX = coord(x, 'view x');
    this.viewY = coord(y, 'view y');
  }

  // Whether the rectangle (x, y, w, h), in the current coordinates, overlaps the clip.
  visible(x: number, y: number, w: number, h: number): boolean {
    const c = this.clipRect,
      sx = x - this.viewX,
      sy = y - this.viewY;
    return sx < c.x1 && sy < c.y1 && sx + w > c.x0 && sy + h > c.y0;
  }

  // Violations found in the last rendered frame, one per broken rule (renders first if
  // commands were added since).
  get violations(): StyleViolation[] {
    this.render();
    return [...this.rules.found.values()];
  }

  image(frame: ImageFrame, x: number, y: number, o: ImageOptions = {}): void {
    this.addImage(frame, x, y, o, true);
  }

  // image(); `checkDraw` false for text()'s glyphs, which the draws rule checked as text.
  private addImage(
    frame: ImageFrame,
    x: number,
    y: number,
    o: ImageOptions,
    checkDraw: boolean,
  ): void {
    const common = this.common(o);
    const sx = coord(x, 'x') - this.viewX,
      sy = coord(y, 'y') - this.viewY;
    const sprite = o.sprite ?? true;
    if (checkDraw && !this.rules.drawAllowed(sprite ? 'sprite' : 'image', sx, sy)) return;
    let angle = checkInt(o.angle ?? 0, 'angle', -COORD_LIMIT, COORD_LIMIT),
      scale = checkInt(o.scale ?? 256, 'scale', 1, 4096);
    const st = this.style;
    if (st.rotation && angle % 4096 !== 0) {
      this.rules.report('rotation', 'image drawn turned', sx, sy);
      if (st.rotation === 'enforce') angle = 0;
    }
    if (st.scale && scale !== 256) {
      this.rules.report('scale', `image drawn at scale ${scale}/256`, sx, sy);
      if (st.scale === 'enforce') scale = 256;
    }
    const ss = st.spriteSizes;
    if (ss && (o.sprite ?? true) && !ss.sizes.some(([w, h]) => w === frame.w && h === frame.h)) {
      const allowed = ss.sizes.map(([w, h]) => `${w}x${h}`).join(', ');
      this.rules.report(
        'spriteSizes',
        `a ${frame.w}x${frame.h} image (allowed: ${allowed})`,
        sx,
        sy,
      );
      if (ss.mode === 'enforce') return;
    }
    const size = `${frame.w}x${frame.h}`;
    if (ss?.oneSize && sprite && this.spriteSize !== null && this.spriteSize !== size) {
      this.rules.report(
        'spriteSizes',
        `a ${size} image; this frame's sprites are ${this.spriteSize}`,
        sx,
        sy,
      );
      if (ss.mode === 'enforce') return;
    }
    const img = frame.image;
    if (st.indexedArt && !(img instanceof IndexedImage && img.transparentZero)) {
      this.rules.report(
        'indexedArt',
        'an RGBA image, or an indexed one whose index 0 is opaque',
        sx,
        sy,
      );
      if (st.indexedArt === 'enforce') return;
    }
    const sa = st.spriteArea;
    if (sa && sprite && (sx < sa.left || sy < sa.top)) {
      this.rules.report(
        'spriteArea',
        `a sprite at (${sx}, ${sy}); sprites start at x ${sa.left}, y ${sa.top}`,
        sx,
        sy,
      );
      if (sa.mode === 'enforce') return;
    }
    let tint = o.tint === undefined ? undefined : color(o.tint);
    if (st.tint && tint !== undefined) {
      this.rules.report('tint', 'image drawn tinted', sx, sy);
      if (st.tint === 'enforce') tint = undefined;
    }
    if (sprite) this.spriteSize ??= size;
    this.add({
      kind: 'image',
      ...common,
      frame,
      x: sx,
      y: sy,
      flipX: !!o.flipX,
      flipY: !!o.flipY,
      alpha: this.rules.alphaRule(alpha16(o.alpha), sx, sy),
      tint,
      angle,
      scale,
      sprite,
      skip: null,
      skipFrom: 0,
      live: !!o.live,
      ...this.paletted(frame, o, sx, sy),
    });
  }

  private affineOption(o: TilemapOptions): Pick<TilemapCommand, 'affine' | 'affineRows'> {
    if (!o.affine) {
      if (o.affineLines) throw new RangeError('affineLines needs the affine option');
      return { affine: null, affineRows: null };
    }
    const { affine, rows } = checkAffine(o, this.height);
    // Style: a turned or scaled map is reported like a turned or scaled image.
    const turned = (A: number, B: number, C: number, D: number) => B !== 0 || C !== 0 || A !== D;
    const scaled = (A: number, D: number) => A !== 256 || D !== 256;
    let isTurned = turned(affine.a, affine.b, affine.c, affine.d),
      isScaled = scaled(affine.a, affine.d);
    if (rows)
      for (let y = 0; y < this.height; y++) {
        const [A, B, C, D] = rows.subarray(y * 4, y * 4 + 4) as unknown as number[];
        isTurned ||= turned(A!, B!, C!, D!);
        isScaled ||= scaled(A!, D!);
      }
    const st = this.style;
    let drop = false;
    if (st.rotation && isTurned) {
      this.rules.report('rotation', 'tilemap drawn turned (affine)');
      drop ||= st.rotation === 'enforce';
    }
    if (st.scale && isScaled) {
      this.rules.report('scale', 'tilemap drawn scaled (affine)');
      drop ||= st.scale === 'enforce';
    }
    if (drop) return { affine: null, affineRows: null };
    // The GPU computes in 32-bit integers: past that, the frame is drawn in software.
    const most = (v: ArrayLike<number> | undefined) => {
      let n = 0;
      if (v) for (let i = 0; i < v.length; i++) n = Math.max(n, Math.abs(v[i]!));
      return n;
    };
    const reach =
      Math.max(
        Math.abs((o.scrollX ?? 0) - affine.cx) + most(o.lineScrollX),
        Math.abs((o.scrollY ?? 0) - affine.cy) + most(o.lineScrollY),
        Math.abs(affine.cx) + this.width,
        Math.abs(this.viewX) + Math.abs(this.viewY) + Math.abs(affine.cx),
        Math.abs(affine.cy) + this.height,
      ) * 32768;
    if (reach >= 0x40000000) this.software = true;
    return { affine, affineRows: rows };
  }

  // One background colour per picture row, under everything (a sky gradient, a backdrop
  // that changes colour below the horizon). Alpha is ignored. Until the next begin().
  lineBackground(colors: ArrayLike<number>): void {
    this.check();
    if (colors.length !== this.height)
      throw new RangeError(
        `lineBackground: ${colors.length} colours, one per row (${this.height})`,
      );
    const out = new Uint32Array(this.height);
    for (let i = 0; i < out.length; i++) out[i] = (color(colors[i]!) | 0xff000000) >>> 0;
    if (!this.rules.allows('lineBackground', true)) return;
    this.bgLines = out;
    this.dirty = true;
  }

  // The palette fields of an image command, with the colorsPerTile and subPalettes rules.
  private paletted(
    frame: ImageFrame,
    o: ImageOptions,
    x: number,
    y: number,
  ): {
    colors: Uint32Array | null;
    offset: number;
    limit: number;
    lut: Uint32Array | null;
    rows: RowColors | null;
  } {
    const img = frame.image;
    if (!(img instanceof IndexedImage)) {
      if (o.palette || o.paletteOffset !== undefined || o.paletteLines)
        throw new RangeError('palette, paletteOffset and paletteLines are for indexed images');
      return { colors: null, offset: 0, limit: 256, lut: null, rows: null };
    }
    const pal = o.palette ?? img.palette;
    if (!pal)
      throw new RangeError(
        "an indexed image needs a palette: the image's own or the palette option",
      );
    let offset = checkInt(o.paletteOffset ?? 0, 'paletteOffset', 0, 255);
    const limit = this.rules.indexLimit(img.maxIndex(frame.sx, frame.sy, frame.w, frame.h), x, y);
    const sp = this.style.subPalettes;
    if (sp && (offset % sp.size !== 0 || offset >= sp.size * sp.count)) {
      this.rules.report(
        'subPalettes',
        `palette offset ${offset} is not one of ${sp.count} runs of ${sp.size}`,
        x,
        y,
      );
      if (sp.mode === 'enforce') offset = (Math.floor(offset / sp.size) % sp.count) * sp.size;
    }
    const colors = pal.snapshot();
    const rows = rowColors(
      colors,
      this.rules.allows('paletteLines', o.paletteLines) ? o.paletteLines : undefined,
    );
    if (rows) this.software = true;
    return {
      colors,
      offset,
      limit,
      lut: lutFor(colors, offset, img.transparentZero, limit),
      rows,
    };
  }

  // Draws another RasterOutput's picture (a virtual NES or SNES, another Stage, ...) as an
  // image with its top-left at (x, y): it takes the image options (layer, scale, alpha,
  // flips, ...) and the style rules like any image. The picture is read now, so present
  // the source first; drawing one source twice in a frame shows the same picture twice.
  output(source: RasterOutput, x: number, y: number, o: OutputOptions = {}): void {
    this.check();
    if (source === this) throw new Error('a Stage cannot draw itself');
    const bytes = source.render();
    let img = this.outputs.get(source);
    if (!img || img.width !== source.width || img.height !== source.height) {
      img = new Image2d(source.width, source.height);
      this.outputs.set(source, img);
    }
    if (bytes.length !== img.pixels.length * 4)
      throw new RangeError(
        `output picture: ${bytes.length} bytes, expected ${img.pixels.length * 4} for ${source.width}x${source.height}`,
      );
    new Uint8Array(img.pixels.buffer, img.pixels.byteOffset, bytes.length).set(bytes);
    const n = this.list.length;
    this.image(img.frame(), x, y, { ...o, sprite: o.sprite ?? false });
    if (this.list.length > n) (this.list[n] as ImageCommand).live = true;
  }

  tilemap(tileset: Tileset, map: TileMap, o: TilemapOptions = {}): void {
    const p = checkInt(o.parallax ?? 256, 'parallax', -4096, 4096);
    const ts = this.style.tileSize;
    if (ts && !ts.sizes.includes(tileset.size)) {
      const allowed = ts.sizes.join(' or ');
      if (ts.mode === 'enforce')
        throw new RangeError(`the style allows ${allowed}-pixel tiles, not ${tileset.size}`);
      this.rules.report('tileSize', `${tileset.size}-pixel tiles (allowed: ${allowed})`);
    }
    this.check();
    if (!this.rules.drawAllowed('tilemap')) return;
    const ia = this.style.indexedArt,
      ti = tileset.image;
    if (ia && !(ti instanceof IndexedImage && ti.transparentZero)) {
      this.rules.report('indexedArt', 'an RGBA tileset, or an indexed one whose index 0 is opaque');
      if (ia === 'enforce') return;
    }
    const bl = this.style.backgroundLayers;
    if (bl && !this.layerMaps.has(map)) {
      if (this.layerMaps.size >= bl.limit) {
        this.rules.report('backgroundLayers', `more than ${bl.limit} tilemap layers in a frame`);
        if (bl.mode === 'enforce') return;
      }
      this.layerMaps.add(map);
    }
    const common = this.common(o);
    const lineScroll = this.rules.allows('lineScroll', o.lineScrollX || o.lineScrollY);
    const affine = this.rules.allows('affine', o.affine);
    const front =
      o.frontLayer === undefined || !this.rules.allows('frontLayer', true)
        ? null
        : checkInt(o.frontLayer, 'frontLayer', -LAYER_LIMIT, LAYER_LIMIT);
    const c: TilemapCommand = {
      kind: 'tilemap',
      ...common,
      tileset,
      map,
      scrollX: coord(o.scrollX ?? 0, 'scrollX') + Math.floor((this.viewX * p) / 256),
      scrollY: coord(o.scrollY ?? 0, 'scrollY') + Math.floor((this.viewY * p) / 256),
      ...wrapAxes(o.wrap),
      ...this.tilePalette(tileset, o),
      cells: front === null ? 0 : 1,
      lineX: lineScroll ? perRow(o.lineScrollX, 'lineScrollX', this.height) : null,
      lineY: lineScroll ? perRow(o.lineScrollY, 'lineScrollY', this.height) : null,
      ...this.affineOption(affine ? o : { ...o, affine: undefined, affineLines: undefined }),
    };
    this.add(c);
    if (front !== null) this.add({ ...c, layer: front, seq: this.list.length, cells: 2 });
  }

  private tilePalette(
    tileset: Tileset,
    o: TilemapOptions,
  ): Pick<TilemapCommand, 'colors' | 'offset' | 'paletteSize' | 'paletteCount' | 'limit' | 'rows'> {
    const img = tileset.image;
    if (!(img instanceof IndexedImage)) {
      if (
        o.palette ||
        o.paletteOffset !== undefined ||
        o.paletteSize !== undefined ||
        o.paletteLines
      )
        throw new RangeError(
          'palette, paletteOffset, paletteSize and paletteLines are for indexed tilesets',
        );
      return {
        colors: null,
        offset: 0,
        paletteSize: 16,
        paletteCount: 0,
        limit: 256,
        rows: null,
      };
    }
    const pal = o.palette ?? img.palette;
    if (!pal)
      throw new RangeError(
        "an indexed tileset needs a palette: the image's own or the palette option",
      );
    let offset = checkInt(o.paletteOffset ?? 0, 'paletteOffset', 0, 255),
      size = checkInt(o.paletteSize ?? 16, 'paletteSize', 1, 256),
      count = 0;
    const sp = this.style.subPalettes;
    if (sp) {
      if (size !== sp.size) {
        this.rules.report(
          'subPalettes',
          `paletteSize ${size}; the style's runs are ${sp.size} colours`,
        );
        if (sp.mode === 'enforce') size = sp.size;
      }
      if (offset % sp.size !== 0 || offset >= sp.size * sp.count) {
        this.rules.report(
          'subPalettes',
          `palette offset ${offset} is not one of ${sp.count} runs of ${sp.size}`,
        );
        if (sp.mode === 'enforce') offset = (Math.floor(offset / sp.size) % sp.count) * sp.size;
      }
      if (sp.mode === 'enforce') count = sp.count;
    }
    const cpt = this.style.colorsPerTile;
    const colors = pal.snapshot();
    const rows = rowColors(
      colors,
      this.rules.allows('paletteLines', o.paletteLines) ? o.paletteLines : undefined,
    );
    if (rows) this.software = true;
    return {
      rows,
      colors,
      offset,
      paletteSize: size,
      paletteCount: count,
      limit: cpt?.mode === 'enforce' ? cpt.limit : 256,
    };
  }

  rect(x: number, y: number, w: number, h: number, c: number, o: ShapeOptions = {}): void {
    this.check();
    if (!this.rules.drawAllowed('rect')) return;
    this.add({
      kind: 'rect',
      ...this.common(o),
      x: coord(x, 'x') - this.viewX,
      y: coord(y, 'y') - this.viewY,
      w: checkInt(w, 'width', 0, COORD_LIMIT),
      h: checkInt(h, 'height', 0, COORD_LIMIT),
      color: color(c),
      alpha: this.rules.alphaRule(alpha16(o.alpha), x - this.viewX, y - this.viewY),
    });
  }

  // From (x0, y0) to (x1, y1), both ends included.
  line(x0: number, y0: number, x1: number, y1: number, c: number, o: ShapeOptions = {}): void {
    this.check();
    if (!this.rules.drawAllowed('line')) return;
    this.add({
      kind: 'line',
      ...this.common(o),
      x0: coord(x0, 'x0') - this.viewX,
      y0: coord(y0, 'y0') - this.viewY,
      x1: coord(x1, 'x1') - this.viewX,
      y1: coord(y1, 'y1') - this.viewY,
      color: color(c),
      alpha: this.rules.alphaRule(alpha16(o.alpha), x0 - this.viewX, y0 - this.viewY),
    });
  }

  // Draws `text` with its top-left at (x, y); returns the width of its widest line.
  text(font: BitmapFont, text: string, x: number, y: number, o: TextOptions = {}): number {
    this.check();
    coord(x, 'x');
    coord(y, 'y');
    const draw = this.rules.drawAllowed('text', x - this.viewX, y - this.viewY);
    let cx = x,
      cy = y,
      widest = 0;
    for (const ch of text) {
      if (ch === '\n') {
        widest = Math.max(widest, cx - x);
        cx = x;
        cy += font.lineHeight;
        continue;
      }
      const g = font.glyph(ch);
      if (g && draw)
        this.addImage(
          g,
          cx,
          cy,
          { layer: o.layer, alpha: o.alpha, tint: o.tint, sprite: false },
          false,
        );
      cx += font.advance;
    }
    return Math.max(widest, cx - x);
  }

  // The picture as RGBA bytes. Draws the commands added since begin() once; later calls
  // without new commands return the same picture.
  render(): Uint8ClampedArray {
    if (!this.dirty) return this.renderer.bytes;
    this.dirty = false;
    const px = this.renderer.render(this.frame());
    if (this.rules.paletteMap) this.rules.palette(px);
    return this.renderer.bytes;
  }

  // The frame as a draw list, for another backend (StageGl): commands in drawing order, with
  // the style rules applied except `palette`, which the backend applies to the finished
  // picture. Closes the frame like render(). The list belongs to the Stage: read it before
  // the next begin().
  frame(): StageFrame {
    this.prepare();
    return {
      width: this.width,
      height: this.height,
      background: this.background,
      commands: this.list,
      palette: this.style.palette?.mode === 'enforce' ? this.style.palette.colors : null,
      backgroundLines: this.bgLines,
      software: this.software,
      composite: this.comp,
      windows: this.spans,
    };
  }

  // Once per frame: sorts the commands and applies the rules that need the whole list.
  private prepare(): void {
    if (this.prepared) return;
    this.prepared = true;
    this.open = false;
    this.list.sort((a, b) => a.layer - b.layer || a.seq - b.seq);
    this.rules.frame(this.list);
  }

  private check(): void {
    if (!this.open) throw new Error('call begin() at the start of each frame before drawing');
  }

  private common(o: LayerOption): Common {
    this.check();
    const { hidden, ...fields } = this.compositeFields(o);
    return {
      layer: checkInt(o.layer ?? 0, 'layer', -LAYER_LIMIT, LAYER_LIMIT),
      seq: this.list.length,
      clip: hidden ? { x0: 0, y0: 0, x1: 0, y1: 0 } : this.clipRect,
      ...fields,
    };
  }

  // The command's screen and effects after the effects rule; `hidden` when it is drawn on
  // the sub screen only and colour math is left out (then nothing of it shows).
  private compositeFields(
    o: LayerOption,
  ): Pick<Common, 'screen' | 'math' | 'mosaic' | 'window'> & { hidden: boolean } {
    const sc = o.screen ?? 'main';
    if (sc !== 'main' && sc !== 'sub' && sc !== 'both')
      throw new RangeError(`screen must be 'main', 'sub' or 'both', not ${String(sc)}`);
    let mosaic = checkInt(o.mosaic ?? 1, 'mosaic', 1, 16);
    let screen: 0 | 1 | 2 = sc === 'main' ? 0 : sc === 'sub' ? 1 : 2;
    let window = checkWindow(o.window, 'window');
    let math = !!o.math,
      hidden = false;
    if (!this.rules.allows('colorMath', math || screen !== 0)) {
      // Without colour math the sub screen does not show.
      math = false;
      hidden = screen === 1;
      screen = 0;
    }
    if (!this.rules.allows('mosaic', mosaic > 1)) mosaic = 1;
    if (!this.rules.allows('window', window)) window = null;
    if (screen !== 0 || mosaic > 1 || window) this.software = true;
    return { screen, math, mosaic, window, hidden };
  }

  // Colour math, brightness and their precision for this frame (see the header). Until
  // the next begin(); a later call replaces the earlier one.
  composite(o: CompositeOptions): void {
    this.check();
    const c = checkComposite(o, this.height);
    let { math, brightness, clip, prevent } = c;
    if (!this.rules.allows('colorMath', math)) math = null;
    if (!this.rules.allows('brightness', brightness)) brightness = null;
    if (!this.rules.allows('window', clip || (math && prevent))) clip = prevent = 0;
    this.comp =
      math || brightness || clip
        ? {
            math,
            brightness,
            bits: c.bits,
            colorWindow: c.colorWindow,
            clip,
            prevent: math ? prevent : 0,
          }
        : null;
    if (this.comp) this.software = true;
    this.dirty = true;
  }

  // The two window spans (see the header): each { left, right } or one per row. Until the
  // next begin(); unset spans are empty.
  windowSpans(
    w1: WindowSpan | ArrayLike<WindowSpan>,
    w2: WindowSpan | ArrayLike<WindowSpan> = { left: 1, right: 0 },
  ): void {
    this.check();
    this.spans = windowRows(w1, w2, this.height);
    this.dirty = true;
  }

  private add(c: Command): void {
    this.list.push(c);
    this.dirty = true;
  }
}

export { Stage };
export type {
  Affine,
  CompositeOptions,
  WindowSpan,
  WindowMode,
  ImageOptions,
  TextOptions,
  OutputOptions,
  ShapeOptions,
  TilemapOptions,
} from './StageOptions.js';
export {
  StageFrame,
  Command as DrawCommand,
  ImageCommand,
  TilemapCommand,
  RectCommand,
  LineCommand,
  Clip,
  lutFor,
  PaletteLines,
  paletteLines,
  WindowUse,
  RowColors,
  turnedBox,
  visibleCells,
  STAGE_MAX_WIDTH,
  STAGE_MAX_HEIGHT,
} from './StageFrame.js';
export { linePoints, colorsAt } from './SoftwareRenderer.js';
