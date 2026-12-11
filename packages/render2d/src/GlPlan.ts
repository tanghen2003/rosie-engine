// Planning for the WebGL backend (StageGl), kept apart from WebGL so it runs and is tested
// anywhere: a frame's draw list becomes a short list of GPU operations.
//
//   images   one instanced draw per run of images that share an image and a clip. Images
//            with rows dropped by spritesPerLine are split into runs of drawn rows, each its
//            own operation with the clip narrowed to those rows.
//   tilemap  one full-clip draw; the shader looks the tiles up.
//   rects    rects and lines (Bresenham, the same pixels as the software renderer) as quads.
import { fixedCos, fixedSin } from '@rosie-engine/core';
import { Image2d, IndexedImage } from './Image2d.js';
import {
  Clip,
  DrawCommand,
  ImageCommand,
  StageFrame,
  TilemapCommand,
  linePoints,
} from './Stage.js';

// Floats per image instance: x, y, w, h, sx, sy, flipX, flipY, cos, sin, scale, alpha
// (0..16), tint r, g, b (each 1..256), palette offset (indexed images).
const IMAGE_FLOATS = 16;
// Floats per rect: x, y, w, h, r, g, b, alpha.
const RECT_FLOATS = 8;

type GlOp =
  | {
      op: 'images';
      image: Image2d | IndexedImage;
      // Indexed images: the palette's colours and the index limit (256: none).
      palette: { colors: Uint32Array; limit: number } | null;
      clip: Clip;
      count: number;
      data: Float32Array;
      // The image is an output's picture copied this frame: upload it again.
      live: boolean;
    }
  | { op: 'tilemap'; command: TilemapCommand }
  | { op: 'rects'; clip: Clip; count: number; data: Float32Array };

const sameClip = (a: Clip, b: Clip) =>
  a === b || (a.x0 === b.x0 && a.y0 === b.y0 && a.x1 === b.x1 && a.y1 === b.y1);
const emptyClip = (c: Clip) => c.x0 >= c.x1 || c.y0 >= c.y1;

// A growing float list (one per open operation).
class Floats {
  data = new Float32Array(256);
  length = 0;
  push(...v: number[]): void {
    if (this.length + v.length > this.data.length) {
      const next = new Float32Array(Math.max(this.data.length * 2, this.length + v.length));
      next.set(this.data);
      this.data = next;
    }
    this.data.set(v, this.length);
    this.length += v.length;
  }
  take(): Float32Array {
    return this.data.slice(0, this.length);
  }
}

const channel = (c: number, shift: number) => ((c >>> shift) & 255) / 255;

function imageInstance(c: ImageCommand): number[] {
  const tint = c.tint;
  // A channel's tint plus one (the shader scales by it / 256); 256 leaves it unchanged.
  const t = (shift: number) => (tint === undefined ? 256 : ((tint >>> shift) & 255) + 1);
  return [
    c.x,
    c.y,
    c.frame.w,
    c.frame.h,
    c.frame.sx,
    c.frame.sy,
    c.flipX ? 1 : 0,
    c.flipY ? 1 : 0,
    fixedCos(c.angle) / 65536,
    fixedSin(c.angle) / 65536,
    c.scale / 256,
    c.alpha,
    t(0),
    t(8),
    t(16),
    c.offset,
  ];
}

// The draw list as GPU operations, in drawing order.
function planFrame(frame: StageFrame): GlOp[] {
  const ops: GlOp[] = [];
  if (frame.backgroundLines) {
    // The per-row background as one-row rects, under everything.
    const data = new Float32Array(frame.height * RECT_FLOATS);
    frame.backgroundLines.forEach((c, y) =>
      data.set([0, y, frame.width, 1, channel(c, 0), channel(c, 8), channel(c, 16), 1], y * 8),
    );
    ops.push({
      op: 'rects',
      clip: { x0: 0, y0: 0, x1: frame.width, y1: frame.height },
      count: frame.height,
      data,
    });
  }
  let images: {
    image: Image2d | IndexedImage;
    clip: Clip;
    colors: Uint32Array | null;
    limit: number;
    count: number;
    floats: Floats;
    live: boolean;
  } | null = null;
  let rects: { clip: Clip; count: number; floats: Floats } | null = null;
  const closeImages = () => {
    if (images)
      ops.push({
        op: 'images',
        image: images.image,
        palette: images.colors ? { colors: images.colors, limit: images.limit } : null,
        clip: images.clip,
        count: images.count,
        data: images.floats.take(),
        live: images.live,
      });
    images = null;
  };
  const closeRects = () => {
    if (rects)
      ops.push({ op: 'rects', clip: rects.clip, count: rects.count, data: rects.floats.take() });
    rects = null;
  };
  const addImage = (c: ImageCommand, clip: Clip) => {
    closeRects();
    if (
      !images ||
      images.image !== c.frame.image ||
      images.colors !== c.colors ||
      images.limit !== c.limit ||
      !sameClip(images.clip, clip)
    ) {
      closeImages();
      images = {
        image: c.frame.image,
        clip,
        colors: c.colors,
        limit: c.limit,
        count: 0,
        floats: new Floats(),
        live: false,
      };
    }
    if (c.live) images.live = true;
    images.floats.push(...imageInstance(c));
    images.count++;
  };
  const addRect = (
    clip: Clip,
    x: number,
    y: number,
    w: number,
    h: number,
    color: number,
    alpha: number,
  ) => {
    closeImages();
    if (!rects || !sameClip(rects.clip, clip)) {
      closeRects();
      rects = { clip, count: 0, floats: new Floats() };
    }
    rects.floats.push(
      x,
      y,
      w,
      h,
      channel(color, 0),
      channel(color, 8),
      channel(color, 16),
      alpha / 16,
    );
    rects.count++;
  };
  for (const c of frame.commands as readonly DrawCommand[]) {
    if (emptyClip(c.clip)) continue;
    if (c.kind === 'image') {
      if (!c.skip) {
        addImage(c, c.clip);
        continue;
      }
      // Runs of rows that are drawn, each with its own clip.
      const skip = c.skip,
        from = c.skipFrom;
      let y = from;
      while (y < from + skip.length) {
        if (skip[y - from]) {
          y++;
          continue;
        }
        let end = y;
        while (end < from + skip.length && !skip[end - from]) end++;
        const clip = {
          x0: c.clip.x0,
          x1: c.clip.x1,
          y0: Math.max(c.clip.y0, y),
          y1: Math.min(c.clip.y1, end),
        };
        if (!emptyClip(clip)) addImage(c, clip);
        y = end;
      }
    } else if (c.kind === 'tilemap') {
      closeImages();
      closeRects();
      ops.push({ op: 'tilemap', command: c });
    } else if (c.kind === 'rect') {
      if (c.alpha && c.w && c.h) addRect(c.clip, c.x, c.y, c.w, c.h, c.color, c.alpha);
    } else if (c.alpha) {
      const clip = c.clip;
      linePoints(c.x0, c.y0, c.x1, c.y1, (x, y) => {
        if (x >= clip.x0 && x < clip.x1 && y >= clip.y0 && y < clip.y1)
          addRect(clip, x, y, 1, 1, c.color, c.alpha);
      });
    }
  }
  closeImages();
  closeRects();
  return ops;
}

export { GlOp, IMAGE_FLOATS, RECT_FLOATS, planFrame };
