import { VramArea } from '../VramLayout.js';
import { GpuVram } from './GpuVram.js';
declare function vramPicture(vram: GpuVram, areas?: readonly VramArea[]): Uint8ClampedArray;
export { vramPicture };
