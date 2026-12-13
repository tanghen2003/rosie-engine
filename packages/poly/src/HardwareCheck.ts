// The hardware check: what a frame drew, compared with a set of PolyLimits. It never changes
// a pixel; it only reports.
//
//   const check = new HardwareCheck(POLY_LIMITS_STRICT);
//   check.begin(screen.fb);            // puts a meter on the framebuffer
//   renderer.render(scene, camera, screen.fb);
//   sprite(screen.fb, icon, 8, 8);
//   const report = check.end();        // one PolyViolation per broken rule
//
// While the meter is on, the rasterizer, the 2D functions and the renderer record into it:
// primitives, pixels by kind, oversized triangles, corners out of range, texture misuse and
// the extensions they used. A frame that never clears the whole picture breaks keptPicture.
import type { Framebuffer15 } from './Framebuffer15.js';
import type { PolyTexture, PolyVertex } from './PolyTypes.js';
import { VramLayout } from './VramLayout.js';
import {
  DEFAULT_WEIGHTS,
  FillWeights,
  PolyLimits,
  PolyRuleName,
  PolyViolation,
} from './PolyLimits.js';

type Found = { count: number; message: string; x: number; y: number };

// What one frame drew, as counts per primitive or per row, never per pixel.
class PolyMeter {
  primitives = 0;
  // Primitives not drawn because an enforced primitives budget was spent.
  dropped = 0;
  // Pixels by fill kind: plain, textured, semi-transparent, textured and semi-transparent.
  readonly pixels = [0, 0, 0, 0];
  // Pixels written over whatever was there (clears, opaque rectangles and opaque untextured
  // triangles), one byte each: the frame stands on its own once they cover the picture.
  covered = new Uint8Array(0);
  // Rules broken by single primitives: count, and the first one's message and place.
  readonly found = new Map<PolyRuleName, Found>();
  // Extensions used, by name, with counts.
  readonly extensions = new Map<string, number>();
  // Textures used, one per pair of texels and color table.
  readonly textures = new Map<PolyTexture['texels'], Map<Uint16Array, PolyTexture>>();

  constructor(readonly limits: PolyLimits) {}

  reset(): void {
    this.primitives = this.dropped = 0;
    this.covered.fill(0);
    this.pixels.fill(0);
    this.found.clear();
    this.extensions.clear();
    this.textures.clear();
  }

  // Marks pixels start .. end - 1 (picture indexes) as written over.
  cover(start: number, end: number): void {
    this.covered.fill(1, start, end);
  }

  fill(kind: number, n: number): void {
    this.pixels[kind]! += n;
  }

  note(rule: PolyRuleName, message: string, x: number, y: number): void {
    const f = this.found.get(rule);
    if (f) f.count++;
    else this.found.set(rule, { count: 1, message, x, y });
  }

  extension(name: string): void {
    this.extensions.set(name, (this.extensions.get(name) ?? 0) + 1);
  }

  // Weighted fill: each pixel 1, plus the texture and semi-transparency weights.
  weightedFill(w: FillWeights = DEFAULT_WEIGHTS): number {
    const p = this.pixels;
    return (
      p[0]! + p[1]! * (1 + w.texture) + p[2]! * (1 + w.semi) + p[3]! * (1 + w.texture + w.semi)
    );
  }

  // Counts a primitive; false when the primitives budget is enforced and spent (the
  // primitive is then not drawn).
  allow(): boolean {
    this.primitives++;
    const p = this.limits.primitives;
    if (!p || p.mode !== 'enforce' || this.primitives <= p.limit) return true;
    this.dropped++;
    return false;
  }

  // A triangle's corners: clamped into screenRange when that is enforced, then checked for
  // size. The corners to draw (the same objects when nothing changed), or null when an
  // enforced polygonSize leaves the triangle out.
  corners(a: PolyVertex, b: PolyVertex, c: PolyVertex): PolyVertex[] | null {
    const L = this.limits,
      r = L.screenRange;
    let x0 = Math.min(a.x, b.x, c.x),
      x1 = Math.max(a.x, b.x, c.x),
      y0 = Math.min(a.y, b.y, c.y),
      y1 = Math.max(a.y, b.y, c.y);
    let out = [a, b, c];
    if (r && (x0 < r.min || y0 < r.min || x1 > r.max || y1 > r.max)) {
      this.note(
        'screenRange',
        `corner outside ${r.min}..${r.max} (x ${x0}..${x1}, y ${y0}..${y1})` +
          (r.mode === 'enforce' ? ', clamped' : ''),
        x0,
        y0,
      );
      if (r.mode === 'enforce') {
        const k = (n: number) => (n < r.min ? r.min : n > r.max ? r.max : n);
        out = out.map((q) => ({ ...q, x: k(q.x), y: k(q.y) }));
        [x0, x1, y0, y1] = [k(x0), k(x1), k(y0), k(y1)];
      }
    }
    const size = L.polygonSize;
    if (size && (x1 - x0 > size.width || y1 - y0 > size.height)) {
      const drop = size.mode === 'enforce';
      this.note(
        'polygonSize',
        `triangle ${x1 - x0}x${y1 - y0} (at most ${size.width}x${size.height})` +
          (drop ? ', not drawn' : ''),
        x0,
        y0,
      );
      if (drop) return null;
    }
    return out;
  }

  // A rectangle drawn as one primitive (a sprite, a glyph, a line's box) at (x, y), w x h,
  // filling `area` pixels of a fill kind: counts it and checks its corners' range.
  // False when the primitives budget is enforced and spent: the rectangle is not drawn.
  sprite(x: number, y: number, w: number, h: number, kind: number, area: number): boolean {
    if (!this.allow()) return false;
    this.fill(kind, area);
    const r = this.limits.screenRange;
    if (r && (x < r.min || y < r.min || x + w - 1 > r.max || y + h - 1 > r.max))
      this.note('screenRange', `rectangle at ${x},${y} reaches outside ${r.min}..${r.max}`, x, y);
    return true;
  }

  // A texture used with coordinates u0..u1, v0..v1 (the last texel drawn).
  texture(
    t: PolyTexture,
    u0: number,
    v0: number,
    u1: number,
    v1: number,
    x: number,
    y: number,
  ): void {
    let byClut = this.textures.get(t.texels);
    if (!byClut) this.textures.set(t.texels, (byClut = new Map()));
    if (!byClut.has(t.clut)) byClut.set(t.clut, t);
    const r = this.limits.textureSize;
    if (!r) return;
    if (t.w > r.max || t.h > r.max || 1 << t.shift > r.max)
      this.note(
        'textureSize',
        `texture ${Math.max(t.w, 1 << t.shift)}x${t.h} (at most ${r.max}x${r.max})`,
        x,
        y,
      );
    else if (u0 < 0 || v0 < 0 || u1 >= r.max || v1 >= r.max)
      this.note(
        'textureSize',
        `texture coordinates ${u0}..${u1}, ${v0}..${v1} outside 0..${r.max - 1}`,
        x,
        y,
      );
  }
}

class HardwareCheck {
  readonly meter: PolyMeter;
  private fb: Framebuffer15 | null = null;
  // The last vram packing: what it was for and its problem (null if it fit).
  private packed: { key: unknown[]; problem: string | null } | null = null;

  constructor(readonly limits: PolyLimits) {
    this.meter = new PolyMeter(limits);
  }

  // Starts a frame: zeroes the meter and puts it on the framebuffer.
  begin(fb: Framebuffer15): void {
    if (this.meter.covered.length !== fb.pixels.length)
      this.meter.covered = new Uint8Array(fb.pixels.length);
    this.meter.reset();
    fb.meter = this.meter;
    this.fb = fb;
  }

  // Whether the frame's textures (those no larger than a page) and pictures fit in video
  // memory: null, or the reason they do not. A frame using the same texel arrays, tables
  // and places as the last one checked reuses its answer, even through new texture objects.
  private vramProblem(w: number, h: number, double: boolean): string | null {
    // Textures larger than a page are textureSize's to report.
    const textures = [...this.meter.textures.values()]
      .flatMap((m) => [...m.values()])
      .filter((t) => 1 << t.shift <= 256 && t.texels.length >> t.shift <= 256);
    const key: unknown[] = [w, h, double];
    for (const t of textures) {
      const p = t.vram;
      key.push(t.texels, t.clut, t.shift, t.depth, p ? `${p.x},${p.y},${p.clutX},${p.clutY}` : '');
    }
    const last = this.packed;
    if (last && last.key.length === key.length && last.key.every((k, i) => k === key[i]))
      return last.problem;
    let problem: string | null = null;
    try {
      const layout = new VramLayout();
      layout.framebuffers(w, h, { double });
      for (const t of textures) layout.place(t);
    } catch (e) {
      problem = (e as Error).message;
    }
    this.packed = { key, problem };
    return problem;
  }

  // Ends the frame: takes the meter off and reports the broken rules, in the order of
  // PolyLimits' fields. The meter keeps the frame's counts until the next begin.
  end(): PolyViolation[] {
    const fb = this.fb;
    if (!fb) throw new Error('HardwareCheck.end without begin');
    fb.meter = null;
    this.fb = null;
    const L = this.limits,
      m = this.meter,
      out: PolyViolation[] = [];
    const add = (rule: PolyRuleName, count: number, message: string, x?: number, y?: number) =>
      out.push({ rule, count, message, ...(x === undefined ? {} : { x, y }) });
    if (L.resolution && !L.resolution.sizes.some(([w, h]) => w === fb.width && h === fb.height))
      add('resolution', 1, `picture ${fb.width}x${fb.height} is not a display mode`);
    if (L.primitives && m.primitives > L.primitives.limit)
      add(
        'primitives',
        m.primitives,
        `${m.primitives} primitives (budget ${L.primitives.limit})` +
          (m.dropped ? `, ${m.dropped} not drawn` : ''),
      );
    const fill = L.fill && m.weightedFill(L.fill.weights ?? DEFAULT_WEIGHTS);
    if (L.fill && fill! > L.fill.limit) add('fill', fill!, `fill ${fill} (budget ${L.fill.limit})`);
    for (const rule of ['polygonSize', 'screenRange', 'textureSize'] as const) {
      const f = m.found.get(rule);
      if (L[rule] && f) add(rule, f.count, f.message, f.x, f.y);
    }
    if (L.extensions && m.extensions.size) {
      const names = [...m.extensions.keys()],
        n = [...m.extensions.values()].reduce((s, v) => s + v, 0);
      add('extensions', n, `beyond the hardware: ${names.join(', ')}`);
    }
    if (L.keptPicture && m.covered.includes(0))
      add('keptPicture', 1, 'the picture was not cleared: it depends on the last frame');
    const vram = L.vram && this.vramProblem(fb.width, fb.height, L.vram.double ?? fb.height <= 256);
    if (vram) add('vram', 1, vram);
    return out;
  }
}

export { PolyMeter, HardwareCheck };
