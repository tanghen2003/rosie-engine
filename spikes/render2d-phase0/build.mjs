// Bundles demo.html into one page: dist/demo.html (`node spikes/render2d-phase0/build.mjs`).
import { build } from 'esbuild';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = new URL('.', import.meta.url);
const expected = JSON.parse(fs.readFileSync(new URL('expected.json', here), 'utf8')).chains;
const out = await build({
  entryPoints: [fileURLToPath(new URL('demo.mjs', here))],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  define: { EXPECTED: JSON.stringify(expected) },
  write: false,
});
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = fs.readFileSync(new URL('demo.html', here), 'utf8').replace('/*BUNDLE*/', () => js);
fs.mkdirSync(new URL('dist/', here), { recursive: true });
fs.writeFileSync(new URL('dist/demo.html', here), html);
console.log(`dist/demo.html ${(html.length / 1024).toFixed(1)} kB`);
