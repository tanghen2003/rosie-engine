// The last steps of a SnesRenderer scanline: which pixels each layer's window covers, then
// color math, master brightness and BGR555 → RGBA output.
import { WindowRegs, WindowSpan, ColorWindowMode } from './VirtualSnesPpu.js';
import { expand5 } from './SnesColor.js';

// Source layer of a main-screen pixel: BG 0..3, OBJ (palettes 4-7, math allowed),
// OBJ + 2 (palettes 0-3, no math) or BACK (the backdrop).
const OBJ = 4,
  BACK = 5;

// Whether `mode` applies to a pixel inside (or outside) the color window.
const inColorMode = (mode: ColorWindowMode, inside: boolean) =>
  mode === 'always' || (mode === 'inside' ? inside : mode === 'outside' ? !inside : false);

const LITTLE_ENDIAN = new Uint8Array(Uint32Array.of(1).buffer)[0] === 1;

// Fills `win` (first `width` entries) for this line from the window spans and each layer's
// settings: bit n = layer n (BG1..BG4, OBJ, color window) is inside its window.
function windowLine(
  regs: WindowRegs,
  spans: [WindowSpan, WindowSpan],
  width: number,
  win: Uint8Array,
): void {
  const [a, b] = spans;
  for (let x = 0; x < width; x++) {
    const in1 = x >= a.left && x <= a.right,
      in2 = x >= b.left && x <= b.right;
    let bits = 0;
    for (let l = 0; l < 6; l++) {
      const lw = regs.layers[l]!;
      if (!lw.w1 && !lw.w2) continue;
      const v1 = in1 !== lw.w1Invert,
        v2 = in2 !== lw.w2Invert;
      let inside: boolean;
      if (!lw.w2) inside = v1;
      else if (!lw.w1) inside = v2;
      else
        inside =
          lw.logic === 'or'
            ? v1 || v2
            : lw.logic === 'and'
              ? v1 && v2
              : lw.logic === 'xor'
                ? v1 !== v2
                : v1 === v2;
      if (inside) bits |= 1 << l;
    }
    win[x] = bits;
  }
}

// One composed line: main and sub screen CGRAM indices, the main pixel's source layer and
// the window bits. With direct color, mainDirect / subDirect hold 0x8000 | BGR555 where the
// pixel's color does not come from CGRAM (0 elsewhere).
type ComposedLine = {
  mainColor: Uint8Array;
  mainSource: Uint8Array;
  subColor: Uint8Array;
  win: Uint8Array;
  mainDirect: Uint16Array;
  subDirect: Uint16Array;
};

// Direct color: an 8bpp pixel value bbgggrrr and the tilemap entry's palette bits ppp
// make the BGR555 color (r = rrr p0 0, g = ggg p1 0, b = bb p2 0 0).
function directColor(v: number, p: number): number {
  const r = ((v & 7) << 2) | ((p & 1) << 1),
    g = (((v >> 3) & 7) << 2) | (p & 2),
    b = ((v >> 6) << 3) | ((p & 4) << 0);
  return r | (g << 5) | (b << 10);
}

// The per-line color math settings.
type MathLine = {
  cgram: Uint16Array;
  // mainDirect / subDirect are filled in for this line.
  direct: boolean;
  fixed: number;
  bright: number;
  useSub: boolean;
  math: { layers: number; subtract: boolean; half: boolean };
  clip: ColorWindowMode;
  prevent: ColorWindowMode;
};

// The bit of the main pixel's source layer in the color math enable mask.
function mathBit(line: ComposedLine, x: number): number {
  const s = line.mainSource[x]!;
  return s === BACK ? 32 : s === OBJ ? 16 : s === OBJ + 2 ? 0 : 1 << s;
}

// Adds or subtracts BGR555 `b` from `a` per component (5 bits, clamped), halved if asked.
function blend(a: number, b: number, subtract: boolean, half: boolean): number {
  let r = a & 31,
    g = (a >> 5) & 31,
    bl = (a >> 10) & 31;
  const r2 = b & 31,
    g2 = (b >> 5) & 31,
    b2 = (b >> 10) & 31;
  if (subtract) {
    r = Math.max(0, r - r2);
    g = Math.max(0, g - g2);
    bl = Math.max(0, bl - b2);
  } else {
    r += r2;
    g += g2;
    bl += b2;
  }
  if (half) {
    r >>= 1;
    g >>= 1;
    bl >>= 1;
  }
  return Math.min(31, r) | (Math.min(31, g) << 5) | (Math.min(31, bl) << 10);
}

// The main pixel's color (before the color window clips it).
function mainColorAt(line: ComposedLine, m: MathLine, x: number): number {
  const md = m.direct ? line.mainDirect[x]! : 0;
  return md ? md & 0x7fff : m.cgram[line.mainColor[x]!]!;
}

// Color math between main and sub screen (or the fixed color), then brightness, for one
// pixel. Returns the BGR555 color.
function mathPixel(line: ComposedLine, m: MathLine, x: number): number {
  let c = mainColorAt(line, m, x);
  const inColor = (line.win[x]! & 32) !== 0;
  if (m.clip !== 'never' && inColorMode(m.clip, inColor)) c = 0;
  const math = m.math;
  if (
    math.layers & mathBit(line, x) &&
    !(m.prevent !== 'never' && inColorMode(m.prevent, inColor))
  ) {
    const subIndex = line.subColor[x]!;
    const subIsBackdrop = !m.useSub || subIndex === 0;
    const sd = m.direct ? line.subDirect[x]! : 0;
    const other = m.useSub && subIndex ? (sd ? sd & 0x7fff : m.cgram[subIndex]!) : m.fixed;
    // Hardware: halving is skipped when the sub screen shows its backdrop.
    c = blend(c, other, math.subtract, math.half && !(m.useSub && subIsBackdrop));
  }
  return dim(c, m.bright);
}

// Master brightness (0..15) on a BGR555 color.
function dim(c: number, bright: number): number {
  if (bright >= 15) return c;
  const k = bright + 1;
  return (
    (((c & 31) * k) >> 4) |
    (((((c >> 5) & 31) * k) >> 4) << 5) |
    (((((c >> 10) & 31) * k) >> 4) << 10)
  );
}

// The even half-pixel of hi-res output: the sub screen's color at x (CGRAM 0 where it is
// transparent), with color math as bsnes does it there. When the main pixel's layer has
// math on (and the color window allows it), the sub color is blended with the main color
// (math on the sub screen) or the fixed color, with the main pixel's add / subtract and
// halving; where the color window clips, the sub color counts as black. Then brightness.
// bsnes takes some of these settings from the previous pixel; here they are this pixel's.
function subPixel(line: ComposedLine, m: MathLine, x: number): number {
  const i = line.subColor[x]!;
  const sd = m.direct ? line.subDirect[x]! : 0;
  const sub = i ? (sd ? sd & 0x7fff : m.cgram[i]!) : m.cgram[0]!;
  const inColor = (line.win[x]! & 32) !== 0;
  const shown = !(m.clip !== 'never' && inColorMode(m.clip, inColor));
  const enabled =
    (m.math.layers & mathBit(line, x)) !== 0 &&
    !(m.prevent !== 'never' && inColorMode(m.prevent, inColor));
  if (!enabled) return dim(shown ? sub : 0, m.bright);
  const withMain = m.useSub && i !== 0;
  const half = m.math.half && shown && !(m.useSub && i === 0);
  const other = withMain ? mainColorAt(line, m, x) : m.fixed;
  return dim(blend(shown ? sub : 0, other, m.math.subtract, half), m.bright);
}

// Writes one BGR555 color as RGBA pixel i (through `words` when the buffer is aligned).
function putPixel(out: Uint8ClampedArray, words: Uint32Array | undefined, i: number, c: number) {
  const r = expand5(c),
    g = expand5(c >> 5),
    b = expand5(c >> 10);
  if (words)
    words[i] = LITTLE_ENDIAN
      ? ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0
      : ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0;
  else {
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = 255;
  }
}

// Color math and output for one line starting at pixel `row`.
function emitMathLine(
  out: Uint8ClampedArray,
  words: Uint32Array | undefined,
  row: number,
  width: number,
  line: ComposedLine,
  m: MathLine,
  colors: Uint16Array | undefined,
): void {
  for (let x = 0; x < width; x++) {
    const c = mathPixel(line, m, x);
    if (colors) colors[row + x] = c;
    putPixel(out, words, row + x, c);
  }
}

// How a line of a hi-res PPU (or a hi-res mode on a normal one) is output, `width` being
// the PPU's width in pixels:
//   'double'      line composed at width; each pixel twice (2 * width out)
//   'interleave'  line composed at width; sub then main color per pixel (pseudo hi-res)
//   'hires'       line composed at 2 * width (modes 5, 6): even x sub, odd x main
//   'odd'         line composed at 2 * width on a normal PPU: the odd (main) half-pixels
type HiresKind = 'double' | 'interleave' | 'hires' | 'odd';
function emitHiresLine(
  out: Uint8ClampedArray,
  words: Uint32Array | undefined,
  row: number,
  width: number,
  line: ComposedLine,
  m: MathLine,
  colors: Uint16Array | undefined,
  kind: HiresKind,
): void {
  const put = (i: number, c: number) => {
    if (colors) colors[row + i] = c;
    putPixel(out, words, row + i, c);
  };
  if (kind === 'odd') for (let x = 0; x < width; x++) put(x, mathPixel(line, m, x * 2 + 1));
  else if (kind === 'hires')
    for (let x = 0; x < width * 2; x++)
      put(x, x & 1 ? mathPixel(line, m, x) : subPixel(line, m, x));
  else
    for (let x = 0; x < width; x++) {
      const c = mathPixel(line, m, x);
      put(x * 2, kind === 'double' ? c : subPixel(line, m, x));
      put(x * 2 + 1, c);
    }
}

// One line of a single color (forced blank, brightness 0).
function emitSolidLine(
  out: Uint8ClampedArray,
  words: Uint32Array | undefined,
  row: number,
  width: number,
  color: number,
  colors: Uint16Array | undefined,
): void {
  for (let x = 0; x < width; x++) {
    if (colors) colors[row + x] = color;
    putPixel(out, words, row + x, color);
  }
}

export {
  OBJ,
  BACK,
  directColor,
  windowLine,
  ComposedLine,
  MathLine,
  mathPixel,
  putPixel,
  emitMathLine,
  HiresKind,
  emitHiresLine,
  emitSolidLine,
};
