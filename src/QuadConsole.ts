// The quad-drawing console's picture side as a game output (core's RasterOutput and
// SnapshottableOutput): the sprite chip (QuadProcessor) and the planes (PlaneUnit).
//
//   const out = new QuadConsole();
//   loadTextures(out.sprites.vram, scene);         // once
//   out.begin();                                   // every frame
//   out.planes.setRotation(0, floor);
//   renderer.render(scene, camera, out.sprites);
//   out.end();
//   out.render();                                  // RGBA, when the host shows the frame
//
// Snapshots hold all that stays from frame to frame: the planes' settings, the color memory,
// and the textures, tables, maps and cells with what is in them now. The sprite picture is
// drawn again every frame, so it is left out, and restoring empties it, unless
// `keepPictures` is set (for a game that skips frames, or a host that shows a restored frame
// before the next one is drawn).
//
// With `sound` (a QuadSound of @rosie-engine/quad/audio), the snapshots hold the sound unit's
// state as well. The game moves it on itself, with its tick() once a frame.
// Arrays get their contents back in place (see ArrayBook), so an array that a game writes
// into belongs to one console. In a new session, load the textures before or after restoring.
import { RasterOutput, SnapshottableOutput, snapshotVersion } from '@rosie-engine/core';
import { ArrayBook } from './ArrayBook.js';
import { PlaneUnit } from './PlaneUnit.js';
import { PlaneSnapshot } from './PlaneState.js';
import { ProcessorSnapshot, QuadProcessor } from './QuadProcessor.js';

const QUAD_SNAPSHOT_VERSION = 1;

type QuadConsoleOptions = {
  width?: number; // default 320
  height?: number; // default 224
  maxCommands?: number; // a frame, default 1024; each takes 40 bytes of the memory
  keepPictures?: boolean;
  sound?: SnapshottableOutput;
};
type QuadConsoleSnapshot = {
  version: number;
  sprites: ProcessorSnapshot;
  planes: PlaneSnapshot;
  sound?: unknown;
};

class QuadConsole implements RasterOutput, SnapshottableOutput {
  readonly width: number;
  readonly height: number;
  readonly keepPictures: boolean;
  readonly sprites: QuadProcessor;
  readonly planes: PlaneUnit;
  private readonly soundUnit: SnapshottableOutput | null;
  // What render() writes.
  readonly frame: Uint8ClampedArray;

  constructor(o: QuadConsoleOptions = {}) {
    const { width = 320, height = 224 } = o,
      book = new ArrayBook();
    [this.width, this.height] = [width, height];
    this.keepPictures = !!o.keepPictures;
    this.soundUnit = o.sound ?? null;
    this.sprites = new QuadProcessor(width, height, o.maxCommands, book);
    this.planes = new PlaneUnit(width, height, book);
    this.frame = new Uint8ClampedArray(width * height * 4);
  }

  // Starts drawing a frame of sprites (QuadProcessor.begin).
  begin(erase = 0): void {
    this.sprites.begin(erase);
  }

  // Shows them.
  end(): void {
    this.sprites.end();
  }

  render(): Uint8ClampedArray {
    return this.planes.render(this.sprites.shown, this.frame);
  }

  // Between frames only: not between begin() and end().
  snapshot(): QuadConsoleSnapshot {
    return {
      version: QUAD_SNAPSHOT_VERSION,
      sprites: this.sprites.snapshot(this.keepPictures),
      planes: this.planes.snapshot(),
      ...(this.soundUnit ? { sound: this.soundUnit.snapshot() } : {}),
    };
  }

  restore(data: unknown): void {
    snapshotVersion(data, QUAD_SNAPSHOT_VERSION, 'quad console');
    const s = data as QuadConsoleSnapshot;
    this.sprites.restore(s.sprites);
    this.planes.restore(s.planes);
    // A snapshot from before the console had sound (null) leaves it silent.
    this.soundUnit?.restore(s.sound ?? null);
  }
}

export { QuadConsole, QuadConsoleOptions, QuadConsoleSnapshot, QUAD_SNAPSHOT_VERSION };
