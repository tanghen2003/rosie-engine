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

// Sets a canvas's pixel size to the output's picture size.
function fitCanvas(canvas: { width: number; height: number }, output: RasterOutput): void {
  canvas.width = output.width;
  canvas.height = output.height;
}

/** @deprecated Use ConsoleCanvas, which draws any console. */
class NesCanvas extends ConsoleCanvas {}

type FrameLoop = { stop(): void };
// Calls `tick(now)` on every animation frame until stopped. An exception in `tick` is
// reported and the loop keeps running, so one bad frame cannot freeze the game.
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

export { Canvas2D, ConsoleCanvas, fitCanvas, NesCanvas, FrameLoop, runFrameLoop };
