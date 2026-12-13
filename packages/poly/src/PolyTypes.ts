// The data the rasterizer works on, shared by its modules.

// A corner: screen position, 8-bit color (r, g, b), texture coordinates (u, v) and, for
// 'texture-fog', a fog color (fr, fg, fb) added after texturing.
type PolyVertex = {
  x: number;
  y: number;
  r: number;
  g: number;
  b: number;
  u: number;
  v: number;
  fr?: number;
  fg?: number;
  fb?: number;
};

// A texture: a window of w x h texels (powers of two) at (ox, oy) in a texel grid whose
// rows are 1 << shift wide; coordinates repeat inside the window. Each texel is looked up
// as clut[texel]: a BGR555 color, 0 transparent, bit 15 semi-transparent. A texture
// written out by hand needs shift (log2 of the grid's row width, at least log2 w) and may
// leave out ox, oy and depth (0, 0 and 4). depth: 4 (16 colors), 8 (256) or 15 (direct
// color: texels are colors and clut is the identity). Textures may share one clut array:
// writing into it changes every texture that uses it (color cycling); PolyConsole does
// the same with color tables in video memory.
type PolyTexture = {
  w: number;
  h: number;
  shift: number;
  ox?: number;
  oy?: number;
  depth?: 4 | 8 | 15;
  texels: Uint8Array | Uint16Array;
  clut: Uint16Array;
  // Where VramLayout placed the texels and the color table, in 16-bit units. Drawing into
  // a Framebuffer15 does not use it.
  vram?: { x: number; y: number; clutX: number; clutY: number };
};

// 'flat': one color. 'gouraud': colors blended and dithered. 'texture': texels as they are.
// 'texture-shaded': texel times the color / 128 (128 leaves it, up to 255 is twice as
// bright). 'texture-fog': the same plus a fog color added. 'blend', 'add', 'subtract' and
// 'quarter': one color mixed into the picture (B/2 + F/2, B + F, B - F, B + F/4).
// The one-color modes take the color of the top corner: give every corner that color.
type PolyMode =
  | 'flat'
  | 'gouraud'
  | 'texture'
  | 'texture-shaded'
  | 'texture-fog'
  | 'blend'
  | 'add'
  | 'subtract'
  | 'quarter';

// How a semi-transparent primitive mixes into the picture.
type SemiMode = 'blend' | 'add' | 'subtract' | 'quarter';

// What a VirtualGpu (@rosie-engine/poly/console) puts on the Framebuffer15 it draws into:
// drawing asks it for each texture as video memory holds it, tells it the rectangle (ends
// exclusive) each primitive may draw in, and the rectangle a fill or clear writes.
type GpuHooks = {
  texture(tex: PolyTexture): PolyTexture;
  area(x0: number, y0: number, x1: number, y1: number): void;
  fill(x0: number, y0: number, x1: number, y1: number): void;
};

export { PolyVertex, PolyTexture, PolyMode, SemiMode, GpuHooks };
