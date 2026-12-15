// Cuts a mapped model's texture up into one whole texture per face, which is what quads
// draw (@rosie-engine/quad), and says how much of the chip's memory they take.
//
//   npx tsc -b && node scripts/quad-textures.mjs model.obj texture.png [out.mjs] [scale]
//
// The sides of the PNG must be powers of two, 8 to 256. `scale` is world units per model
// unit (default 1). Without out.mjs it only reports. The module it writes exports
// `geometry` and `textures`: new QuadMesh(geometry, textures).
import fs from 'node:fs';
import { parseObj, quantizeTexture } from '@rosie-engine/poly';
import { QUAD_VRAM_BYTES, bakeTextures } from '@rosie-engine/quad';
import { decodePng } from '@rosie-engine/render2d';

const [obj, png, out, scale = '1'] = process.argv.slice(2);
if (!obj || !png) {
  console.error('usage: node scripts/quad-textures.mjs model.obj texture.png [out.mjs] [scale]');
  process.exit(1);
}
const image = decodePng(fs.readFileSync(png));
if (image.width !== image.height) throw new RangeError(`${png}: not square`);
const map = quantizeTexture(image.width, image.height, image.rgba, { colors: 'direct' });
const geometry = parseObj(fs.readFileSync(obj, 'utf8'), {
  scale: Number(scale),
  uvSize: image.width,
});
const { textures, count, bytes } = bakeTextures(geometry, map);
const share = ((bytes * 100) / QUAD_VRAM_BYTES).toFixed(1);
console.log(
  `${geometry.faces.length} faces, ${count} textures, ${bytes} bytes (${share}% of the memory)`,
);
if (out) fs.writeFileSync(out, moduleOf());

// The model and its textures as a module; shared textures and tables stay shared.
function moduleOf() {
  const list = [...new Set(textures)].filter(Boolean);
  const table = list.find((t) => 'table' in t)?.table;
  const words = (a) => `${a.constructor.name}.of(${a.join()})`;
  const lines = [
    '// Made by scripts/quad-textures.mjs.',
    "import { Geometry } from '@rosie-engine/poly';",
    table ? `const table = ${words(table)};` : '',
    `const cuts = [`,
    ...list.map(
      (t) => `  { w: ${t.w}, h: ${t.h}, texels: ${words(t.texels)}${table ? ', table' : ''} },`,
    ),
    `];`,
    `export const textures = ${JSON.stringify(textures.map((t) => (t ? list.indexOf(t) : null)))}`,
    `  .map((i) => (i === null ? null : cuts[i]));`,
    `export const geometry = new Geometry(`,
    `  ${JSON.stringify(geometry.positions)},`,
    `  ${JSON.stringify(geometry.faces.map(({ idx, normal }) => ({ idx, normal })))},`,
    `);`,
    '',
  ];
  return lines.filter((l, i) => l || i === lines.length - 1).join('\n');
}
