// Mode 7 helpers: packing the plane into VRAM, rotation/zoom matrices and a perspective
// floor as HDMA. Integer maths only (fixedSin/fixedCos), so a game may call these from
// `present` or keep their results in state.
import { fixedCos, fixedSin } from '@rosie-engine/core';
import { HdmaWrite, Mode7Regs, SNES_HEIGHT, SNES_WIDTH } from './VirtualSnesPpu.js';

const MODE7_MAP_SIZE = 128; // tiles per side; the plane is 1024x1024 pixels
const clamp16 = (v: number) => Math.max(-32768, Math.min(32767, Math.trunc(v)));

// The Mode 7 VRAM image: `map` is 128x128 tile numbers (bytes), `pixels` is up to 256
// tiles of 64 color indices each (bytes). Word i = map[i] | pixels[i] << 8.
function mode7Words(map: ArrayLike<number>, pixels: ArrayLike<number>): Uint16Array {
  if (map.length !== MODE7_MAP_SIZE * MODE7_MAP_SIZE) throw new RangeError('map is 128x128');
  if (pixels.length > 256 * 64 || pixels.length % 64) throw new RangeError('up to 256 tiles of 64');
  const words = new Uint16Array(0x4000);
  for (let i = 0; i < 0x4000; i++)
    words[i] = (map[i]! & 0xff) | ((i < pixels.length ? pixels[i]! & 0xff : 0) << 8);
  return words;
}

type Mode7Matrix = Pick<Mode7Regs, 'a' | 'b' | 'c' | 'd'>;

// Rotation by `angle` (ANGLE_UNITS per turn, clockwise on screen) and zoom in 8.8
// (256 = 1:1, 512 = the plane drawn twice as large).
function mode7Matrix(angle: number, zoom = 256): Mode7Matrix {
  if (!Number.isInteger(zoom) || zoom <= 0) throw new RangeError(`zoom ${zoom}`);
  const cos = fixedCos(angle),
    sin = fixedSin(angle);
  return {
    a: clamp16(cos / zoom),
    b: clamp16(sin / zoom),
    c: clamp16(-sin / zoom),
    d: clamp16(cos / zoom),
  };
}

type PerspectiveOptions = {
  // Camera position on the plane (pixels) and heading (ANGLE_UNITS; 0 looks toward -y).
  x: number;
  y: number;
  angle: number;
  // Height of the camera above the plane and the focal length, in pixels.
  height: number;
  focal?: number;
  // Screen line of the horizon; the floor starts on the next line. Lines up to the
  // horizon are left to the caller (sky layer, or BG1 off through a mainScreen write).
  horizon: number;
  // Picture size (default 256x224); pass the PPU's for a bigger picture, so the camera
  // sits in the middle of it and the floor reaches the bottom line.
  pictureWidth?: number;
  pictureHeight?: number;
  /** @deprecated Use pictureWidth. */
  width?: number;
};

// A perspective floor: register values to set once, plus one matrix write per line.
function mode7Perspective(o: PerspectiveOptions): {
  regs: Pick<Mode7Regs, 'centerX' | 'centerY' | 'scrollX' | 'scrollY'>;
  hdma: HdmaWrite[];
} {
  const focal = o.focal ?? 256;
  const half = Math.floor((o.pictureWidth ?? o.width ?? SNES_WIDTH) / 2);
  const pictureHeight = o.pictureHeight ?? SNES_HEIGHT;
  if (!Number.isInteger(o.horizon) || o.horizon < 0 || o.horizon >= pictureHeight - 1)
    throw new RangeError(`horizon ${o.horizon}`);
  if (!(o.height > 0) || !(focal > 0)) throw new RangeError('height and focal must be positive');
  const x = Math.trunc(o.x),
    y = Math.trunc(o.y);
  const cos = fixedCos(o.angle),
    sin = fixedSin(o.angle);
  const hdma: HdmaWrite[] = [];
  for (let line = o.horizon + 1; line < pictureHeight; line++) {
    const depth = line - o.horizon;
    // Lateral scale s = height / depth; forward distance = s * focal, spread over `line`
    // because the hardware multiplies b and d by the screen line.
    hdma.push({
      line,
      target: 'mode7',
      a: clamp16((cos * o.height) / (depth * 256)),
      c: clamp16((sin * o.height) / (depth * 256)),
      b: clamp16((sin * o.height * focal) / (depth * line * 256)),
      d: clamp16((-cos * o.height * focal) / (depth * line * 256)),
    });
  }
  // With center = camera and scroll = camera - (half, 0), X = a(sx - half) + b*sy + x.
  return { regs: { centerX: x, centerY: y, scrollX: x - half, scrollY: y }, hdma };
}

export {
  MODE7_MAP_SIZE,
  mode7Words,
  Mode7Matrix,
  mode7Matrix,
  PerspectiveOptions,
  mode7Perspective,
};
