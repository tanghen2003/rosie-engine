// @rosie-engine/poly/console: the 32-bit era console's GPU as a virtual device. Video
// memory holds the pictures, textures and color tables; drawing reads textures from it
// and writes the picture into it, so color cycling, render-to-VRAM and the mask bit work
// as on the hardware. A separate entry point: games that draw straight into a
// Framebuffer15 (PolyScreen) bundle none of it.
export * from './console/GpuVram.js';
export * from './console/GpuTextures.js';
export * from './console/GpuMask.js';
export * from './console/VirtualGpu.js';
export * from './console/PolyConsole.js';
export * from './console/VramPicture.js';
