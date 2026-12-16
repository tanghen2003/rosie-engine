#!/usr/bin/env node
// rosie-pack: builds an asset pack from PNG files and a JSON spec (see AssetBuild.ts).
//
//   rosie-pack assets.json public/assets.r2d          fails (exit 1) on any style problem
//   rosie-pack assets.json public/assets.r2d --warn   reports problems, writes the pack anyway
//
// File paths in the spec are relative to the spec's folder.
import fs from 'node:fs';
import path from 'node:path';
import { buildAssetPack } from '../dist/index.js';

const args = process.argv.slice(2);
const warnOnly = args.includes('--warn');
const [specPath, outPath] = args.filter((a) => !a.startsWith('--'));
if (!specPath || !outPath) {
  console.error('usage: rosie-pack <spec.json> <out.r2d> [--warn]');
  process.exit(2);
}
try {
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  const dir = path.dirname(path.resolve(specPath));
  const { bytes, data, problems } = buildAssetPack(
    spec,
    (f) => new Uint8Array(fs.readFileSync(path.resolve(dir, f))),
  );
  for (const p of problems) console.error(`${warnOnly ? 'warning' : 'error'}: ${p.message}`);
  if (problems.length && !warnOnly) {
    console.error(
      `${problems.length} style problem(s); nothing written (use --warn to write anyway)`,
    );
    process.exit(1);
  }
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, bytes);
  const count = (o) => Object.keys(o).length;
  console.log(
    `${outPath}: ${bytes.length} bytes; ${count(data.images)} images, ${count(data.frames)} frames, ` +
      `${count(data.fonts)} fonts, ${count(data.tilesets)} tilesets` +
      (problems.length ? `; ${problems.length} style warning(s)` : ''),
  );
} catch (e) {
  console.error(`rosie-pack: ${e.message}`);
  process.exit(1);
}
