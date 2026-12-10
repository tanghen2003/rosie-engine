// Artificial test pattern only. Never loaded by the game or copied to dist.
export function syntheticChr() {
  const chr = new Uint8Array(4096);
  for (let y = 0; y < 8; y++) {
    chr[y] = 0x80 >> y;
    chr[y + 8] = 1 << y;
  }
  return chr;
}
export function expectedPixel(x, y) {
  return Number(x === y) | (Number(x === 7 - y) << 1);
}
