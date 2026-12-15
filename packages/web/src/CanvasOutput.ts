// Draws any console's frames on a <canvas>, and runs a requestAnimationFrame loop.
import { RasterOutput } from '@rosie-engine/core';

type Canvas2D = {
  putImageData(image: ImageData, x: number, y: number): void;
  createImageData(w: number, h: number): ImageData;
};

// Draws any RasterOutput (NesConsole, or another console) at 1:1. Reuses one ImageData,
// recreated if the output's size changes. Size the canvas to the output (`fitCanvas`) and
// scale it with CSS (image-rendering: pixelated).
class ConsoleCanvas {
  private image: ImageData | null = null;
  constructor(private readonly ctx: Canvas2D) {}
  draw(output: RasterOutput): void {
    const frame = output.render();
    const { width, height } = output;
    if (frame.length !== width * height * 4)
      throw new RangeError(`frame is ${frame.length} bytes, expected ${width}x${height}x4`);
    if (!this.image || this.image.width !== width || this.image.height !== height)
      this.image = this.ctx.createImageData(width, height);
    this.image.data.set(frame);
    this.ctx.putImageData(this.image, 0, 0);
  }
}

// Sets a canvas's pixel size to the output's picture size. When the output's pixels are
// not square (`pixelAspect`), also sets the canvas's CSS aspect ratio so CSS scaling shows
// them at their shape; back to square pixels, it clears the ratio it set. A square-pixel
// output never touches a ratio set by the page.
function fitCanvas(
  canvas: { width: number; height: number; style?: { aspectRatio: string } },
  output: RasterOutput,
): void {
  canvas.width = output.width;
  canvas.height = output.height;
  const style = canvas.style;
  if (!style) return;
  const aspect = output.pixelAspect ?? 1;
  if (aspect !== 1) {
    style.aspectRatio = `${output.width * aspect} / ${output.height}`;
    fittedAspect.set(style, style.aspectRatio);
  } else if (fittedAspect.has(style)) {
    // Back to square pixels: clear the ratio fitCanvas set, unless the page changed it.
    if (style.aspectRatio === fittedAspect.get(style)) style.aspectRatio = '';
    fittedAspect.delete(style);
  }
}
// The aspect ratio fitCanvas last set on each canvas style.
const fittedAspect = new WeakMap<object, string>();

// The size a picture shows at, in square units: width * pixelAspect by height.
function displaySize(output: RasterOutput): { width: number; height: number } {
  return { width: output.width * (output.pixelAspect ?? 1), height: output.height };
}

// Picture width that matches a display's aspect ratio at a fixed picture height, for
// consoles with a configurable width (e.g. NesConsole's `width` option). Rounds to the
// nearest multiple of `step` (default 1, any integer) and clamps to [min, max]. Pass the area the game
// will fill, e.g. window.innerWidth and window.innerHeight.
type PictureWidthOptions = { min: number; max: number; step?: number };
function pictureWidthFor(
  displayWidth: number,
  displayHeight: number,
  pictureHeight: number,
  options: PictureWidthOptions,
): number {
  const step = options.step ?? 1;
  if (!(displayWidth > 0) || !(displayHeight > 0) || !(pictureHeight > 0))
    throw new RangeError('display and picture sizes must be positive');
  if (!Number.isInteger(step) || step < 1) throw new RangeError(`step ${step}`);
  const lo = Math.ceil(options.min / step) * step,
    hi = Math.floor(options.max / step) * step;
  if (lo > hi) throw new RangeError(`no multiple of ${step} in ${options.min}..${options.max}`);
  const ideal = Math.round((pictureHeight * displayWidth) / displayHeight / step) * step;
  return Math.min(hi, Math.max(lo, ideal));
}

// Picture size that fills a display area at a fixed pixel scale, for consoles with a
// configurable width and height: every picture pixel becomes `scale` x `scale` display
// pixels, so a bigger display shows more of the world rather than bigger pixels. Each
// side is floor(display / scale), clamped to its [min, max].
type PictureSizeLimits = {
  minWidth: number;
  maxWidth: number;
  minHeight: number;
  maxHeight: number;
};
function pictureSizeFor(
  displayWidth: number,
  displayHeight: number,
  scale: number,
  limits: PictureSizeLimits,
): { width: number; height: number } {
  if (!(displayWidth > 0) || !(displayHeight > 0) || !(scale > 0))
    throw new RangeError('display size and scale must be positive');
  if (limits.minWidth > limits.maxWidth || limits.minHeight > limits.maxHeight)
    throw new RangeError('min above max');
  const fit = (n: number, lo: number, hi: number) =>
    Math.min(Math.floor(hi), Math.max(Math.ceil(lo), Math.floor(n / scale)));
  return {
    width: fit(displayWidth, limits.minWidth, limits.maxWidth),
    height: fit(displayHeight, limits.minHeight, limits.maxHeight),
  };
}

/** @deprecated Use ConsoleCanvas, which draws any console. */
class NesCanvas extends ConsoleCanvas {}

type FrameLoop = { stop(): void };
// Calls `tick(now)` on every animation frame until stopped. An exception in `tick` is
// reported and the loop keeps running, so one bad frame cannot freeze the page. (A game
// session whose `step` threw stays stopped until it is rewound: GameHarness.failure.)
function runFrameLoop(
  tick: (now: number) => void,
  raf: (cb: (now: number) => void) => unknown = (cb) => globalThis.requestAnimationFrame(cb),
  report: (e: unknown) => void = (e) => console.error(e),
): FrameLoop {
  let running = true;
  const frame = (now: number) => {
    if (!running) return;
    try {
      tick(now);
    } catch (e) {
      report(e);
    }
    raf(frame);
  };
  raf(frame);
  return { stop: () => void (running = false) };
}

export {
  Canvas2D,
  ConsoleCanvas,
  fitCanvas,
  displaySize,
  pictureWidthFor,
  PictureWidthOptions,
  pictureSizeFor,
  PictureSizeLimits,
  NesCanvas,
  FrameLoop,
  runFrameLoop,
};
