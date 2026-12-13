// Bundles Lantern Duel into one self-contained HTML page: dist-web/index.html.
// Run `tsc -b` first so the engine packages' dist is current (the lead registers an npm script for it).
import { build } from 'esbuild';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
const here = new URL('.', import.meta.url);
const out = await build({
  entryPoints: [fileURLToPath(new URL('src/host/main.mjs', here))],
  bundle: true,
  minify: true,
  format: 'iife',
  target: 'es2020',
  write: false,
});
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = fs.readFileSync(new URL('index.html', here), 'utf8').replace('/*BUNDLE*/', () => js);
fs.mkdirSync(new URL('dist-web/', here), { recursive: true });
fs.writeFileSync(new URL('dist-web/index.html', here), html);
console.log(
  `dist-web/index.html ${(html.length / 1024).toFixed(1)} kB (script ${(js.length / 1024).toFixed(1)} kB)`,
);
