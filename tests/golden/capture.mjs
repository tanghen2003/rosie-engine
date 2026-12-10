// Renders many random synthetic scenes and hashes the outputs.
// `node tests/golden/capture.mjs --write` records the hashes; the test compares against them.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SpriteRenderer, MetaspriteAtlas } from '@rosie-engine/nes';
import { NesChrTileAtlas } from '@rosie-engine/nes';
import { NesNametableMemory } from '@rosie-engine/nes';
import { buildOam } from '@rosie-engine/nes';

export function captureHashes() {
  let seed = 99;
  const rand = (n) => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed % n;
  };
  const hashes = {};
  const h = (name, data) =>
    (hashes[name] = createHash('sha256')
      .update(Buffer.from(data.buffer, data.byteOffset, data.byteLength))
      .digest('hex'));
  for (let scene = 0; scene < 40; scene++) {
    const chr = Uint8Array.from({ length: 4096 }, () => (rand(3) ? rand(256) : 0));
    const page = Uint8Array.from({ length: 1024 }, () => rand(256));
    const system = Array.from({ length: 64 }, (_, i) => [i * 4, 255 - i, i * 3]);
    const graphics = { chr, spriteRGB: (attr, i) => system[((attr & 3) * 4 + i) & 63] };
    const objects = Array.from({ length: 4 + rand(28) }, (_, slot) => ({
      slot,
      x: rand(280) - 12,
      y: rand(260) - 10,
      flip: rand(2) === 1,
      behind: rand(4) === 0,
      parts: Array.from({ length: 1 + rand(6) }, () => ({
        tile: rand(256),
        attr: rand(256) & 0xc3,
        dx: rand(4) * 8 - 8,
        dy: rand(4) * 8 - 8,
      })),
    }));
    const oam = buildOam(objects, [], { slots: 32, reverse: (scene & 1) === 1 });
    const bg = Uint8Array.from({ length: 256 * 240 }, () => (rand(3) ? 0 : 1 + rand(15)));
    const out = new Uint8ClampedArray(256 * 240 * 4);
    const r = new SpriteRenderer();
    r.render(oam, graphics, bg, out);
    // Second render on the same renderer exercises the cached frame path.
    const out2 = new Uint8ClampedArray(256 * 240 * 4);
    r.render(oam, graphics, bg, out2);
    h(`render-${scene}`, out);
    h(`render-cached-${scene}`, out2);
    const partsOut = new Uint8ClampedArray(40 * 40 * 4);
    r.partsRGBA(objects[0].parts, graphics, -8, -8, 40, 40, partsOut);
    h(`parts-${scene}`, partsOut);
    h(`nametable-${scene}`, NesNametableMemory.visibleIndices(page, chr));
    const atlas = new NesChrTileAtlas();
    h(
      `nametable-reader-${scene}`,
      NesNametableMemory.visibleIndices(
        page,
        chr,
        (t, x, y) => (atlas.prepare(chr, t), atlas.pixel(t, x, y, 0)),
      ),
    );
    const meta = new MetaspriteAtlas(atlas);
    const group = oam.filter((e) => e.slot === oam[0]?.slot);
    const f = meta.frame(group);
    h(`meta-${scene}`, f ? Uint8Array.from([f.x, f.y, f.w, f.h, ...f.indices]) : new Uint8Array(1));
  }
  return hashes;
}

const file = fileURLToPath(new URL('./hashes.json', import.meta.url));
if (process.argv.includes('--write')) {
  writeFileSync(file, JSON.stringify(captureHashes(), null, 2) + '\n');
  console.log('golden hashes written');
}
export const goldenFile = file;
export const readGolden = () => JSON.parse(readFileSync(file, 'utf8'));
