// Images, frames and tilesets for Stage.
//
// Pixels are packed RGBA in a Uint32Array: r | g << 8 | b << 16 | a << 24. On a
// little-endian machine (every browser's target) the bytes are in canvas ImageData order,
// so a Stage hands its picture to a canvas without converting it.
//
// Alpha is per pixel: 0 is transparent (skipped), 255 opaque, anything between blends.
// Images are loaded once (in `prepare`) and not changed afterwards: a Stage keeps no copy.

const IMAGE_MAX_SIZE = 4096;

function checkInt(v: number, name: string, min: number, max: number): number {
  if (!Number.isInteger(v) || v < min || v > max)
    throw new RangeError(`${name} ${v}: must be an integer in ${min}..${max}`);
  return v;
}

// One color: r, g, b, a in 0..255.
function rgba(r: number, g: number, b: number, a = 255): number {
  checkInt(r, 'red', 0, 255);
  checkInt(g, 'green', 0, 255);
  checkInt(b, 'blue', 0, 255);
  checkInt(a, 'alpha', 0, 255);
  return (r | (g << 8) | (b << 16) | (a << 24)) >>> 0;
}

// A rectangle of an image, the unit every drawing command takes.
type ImageFrame = {
  readonly image: Image2d;
  readonly sx: number;
  readonly sy: number;
  readonly w: number;
  readonly h: number;
};

class Image2d {
  readonly pixels: Uint32Array;
  constructor(
    readonly width: number,
    readonly height: number,
    pixels?: Uint32Array,
  ) {
    checkInt(width, 'image width', 1, IMAGE_MAX_SIZE);
    checkInt(height, 'image height', 1, IMAGE_MAX_SIZE);
    if (pixels && pixels.length !== width * height)
      throw new RangeError(`image pixels: ${pixels.length}, expected ${width * height}`);
    this.pixels = pixels ?? new Uint32Array(width * height);
  }

  // From RGBA bytes (width * height * 4), e.g. decoded at build time.
  static fromRgba(width: number, height: number, bytes: ArrayLike<number>): Image2d {
    const img = new Image2d(width, height);
    if (bytes.length !== width * height * 4)
      throw new RangeError(`image bytes: ${bytes.length}, expected ${width * height * 4}`);
    const p = img.pixels;
    for (let i = 0, o = 0; i < p.length; i++, o += 4)
      p[i] =
        (bytes[o]! | (bytes[o + 1]! << 8) | (bytes[o + 2]! << 16) | (bytes[o + 3]! << 24)) >>> 0;
    return img;
  }

  get(x: number, y: number): number {
    checkInt(x, 'x', 0, this.width - 1);
    checkInt(y, 'y', 0, this.height - 1);
    return this.pixels[y * this.width + x]!;
  }

  set(x: number, y: number, color: number): void {
    checkInt(x, 'x', 0, this.width - 1);
    checkInt(y, 'y', 0, this.height - 1);
    this.pixels[y * this.width + x] = checkInt(color, 'color', 0, 0xffffffff);
  }

  // The rectangle (sx, sy, w, h) of this image; the whole image by default.
  frame(sx = 0, sy = 0, w = this.width - sx, h = this.height - sy): ImageFrame {
    checkInt(sx, 'frame x', 0, this.width - 1);
    checkInt(sy, 'frame y', 0, this.height - 1);
    checkInt(w, 'frame width', 1, this.width - sx);
    checkInt(h, 'frame height', 1, this.height - sy);
    return { image: this, sx, sy, w, h };
  }

  // Frames of a grid of `w` x `h` cells, row by row (a sprite sheet or animation strip).
  frames(w: number, h: number, count?: number): ImageFrame[] {
    checkInt(w, 'cell width', 1, this.width);
    checkInt(h, 'cell height', 1, this.height);
    const columns = Math.floor(this.width / w);
    const total = columns * Math.floor(this.height / h);
    const n = count === undefined ? total : checkInt(count, 'frame count', 1, total);
    const out: ImageFrame[] = [];
    for (let i = 0; i < n; i++)
      out.push(this.frame((i % columns) * w, Math.floor(i / columns) * h, w, h));
    return out;
  }
}

// A grid of square tiles in an image, for Stage.tilemap. Tile t (0-based) is cell t of the
// grid, row by row. `opaque` (no pixel with alpha below 255) lets the renderer copy rows.
type Tileset = {
  readonly image: Image2d;
  readonly size: number;
  readonly columns: number;
  readonly count: number;
  readonly opaque: boolean;
};

function tileset(image: Image2d, size: number): Tileset {
  checkInt(size, 'tile size', 1, Math.min(256, image.width, image.height));
  const columns = Math.floor(image.width / size);
  const count = columns * Math.floor(image.height / size);
  let opaque = true;
  for (let t = 0; t < count && opaque; t++) {
    const ox = (t % columns) * size,
      oy = Math.floor(t / columns) * size;
    for (let y = 0; y < size && opaque; y++)
      for (let x = 0; x < size; x++)
        if (image.pixels[(oy + y) * image.width + ox + x]! >>> 24 !== 255) {
          opaque = false;
          break;
        }
  }
  return { image, size, columns, count, opaque };
}

// A map of tile numbers, row by row: 0 is empty, n is tileset tile n - 1. It wraps in both
// directions when scrolled.
type TileMap = { readonly width: number; readonly height: number; readonly tiles: Uint16Array };

function tileMap(width: number, height: number, tiles?: ArrayLike<number>): TileMap {
  checkInt(width, 'map width', 1, 65536);
  checkInt(height, 'map height', 1, 65536);
  if (tiles && tiles.length !== width * height)
    throw new RangeError(`map tiles: ${tiles.length}, expected ${width * height}`);
  const out = new Uint16Array(width * height);
  if (tiles) for (let i = 0; i < out.length; i++) out[i] = checkInt(tiles[i]!, 'tile', 0, 65535);
  return { width, height, tiles: out };
}

// The tile at tile coordinates (tx, ty). Outside the map: 0 (empty), or with `wrap` the
// tile the map repeats there (as Stage.tilemap draws it by default). For collision checks in
// `step`.
function tileAt(map: TileMap, tx: number, ty: number, wrap = false): number {
  checkInt(tx, 'tile x', -0x7fffffff, 0x7fffffff);
  checkInt(ty, 'tile y', -0x7fffffff, 0x7fffffff);
  if (wrap) {
    tx = ((tx % map.width) + map.width) % map.width;
    ty = ((ty % map.height) + map.height) % map.height;
  } else if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return 0;
  return map.tiles[ty * map.width + tx]!;
}

// Changes one tile (a door opens, a block breaks). Outside the map is an error.
function setTile(map: TileMap, tx: number, ty: number, tile: number): void {
  checkInt(tx, 'tile x', 0, map.width - 1);
  checkInt(ty, 'tile y', 0, map.height - 1);
  map.tiles[ty * map.width + tx] = checkInt(tile, 'tile', 0, 65535);
}

export {
  rgba,
  Image2d,
  ImageFrame,
  Tileset,
  tileset,
  TileMap,
  tileMap,
  tileAt,
  setTile,
  checkInt,
  IMAGE_MAX_SIZE,
};
