// @ts-check
// The hardware panel's view of video memory: where the harbour's picture and textures
// would sit in the era's 1024 x 512 VRAM (VramLayout), with the textures and their color
// tables uploaded (4-bit texels show as gray levels) and the last picture copied in.
import { VramLayout } from '@rosie-engine/poly';
import { GpuVram, vramPicture } from '@rosie-engine/poly/console';
import { TEXTURES } from '../content/textures.mjs';

const layout = new VramLayout();
layout.framebuffers(320, 240);
const vram = new GpuVram();
// `containers` is a list of three colorways.
for (const t of Object.values(TEXTURES).flat()) vram.upload(layout.place(t));

// RGBA, 1024 x 512, with `fb` (the screen's picture) in the picture area.
/** @param {import('@rosie-engine/poly').Framebuffer15} fb */
function vramView(fb) {
  vram.write(0, 0, fb.width, fb.height, fb.pixels);
  return vramPicture(vram, layout.areas);
}

// Bytes used in VRAM by kind, as the layout counts them.
const vramReport = () => layout.report();

export { vramView, vramReport };
