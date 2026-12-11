// Guards the engine packages against game-specific leakage and layering mistakes:
// - no ROM address annotations such as $C0D7 in comments or code;
// - relative imports stay inside their own package;
// - packages import only the entry points listed in `allowed` (core imports no package);
// - every source file is reachable from the package's public index.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../packages/', import.meta.url));
// Packages each engine package may import (by entry point). web draws any console, so it
// depends on core only. nes and snes draw into render2d, but only from their render2d
// entry (and the modules only it reaches), so a game that does not use render2d does not
// bundle it; render2d never imports them, so the layers stay core -> render2d -> consoles.
const allowed = {
  core: [],
  nes: ['@rosie-engine/core', '@rosie-engine/core/retro', '@rosie-engine/render2d'],
  snes: ['@rosie-engine/core', '@rosie-engine/core/retro', '@rosie-engine/render2d'],
  web: ['@rosie-engine/core'],
  render2d: ['@rosie-engine/core'],
};
// Entry files (package.json "exports"); every other module is exported from index.ts.
const entries = {
  core: ['index.ts', 'retro.ts', 'lint.ts'],
  nes: ['index.ts', 'render2d.ts'],
  snes: ['index.ts', 'render2d.ts'],
  web: ['index.ts'],
  render2d: ['index.ts'],
};
const problems = [];
let count = 0;
for (const pkg of Object.keys(allowed)) {
  const src = path.join(root, pkg, 'src');
  const files = readdirSync(src, { recursive: true })
    .map((f) => String(f).replaceAll('\\', '/'))
    .filter((f) => f.endsWith('.ts'));
  count += files.length;
  const index = readFileSync(path.join(src, 'index.ts'), 'utf8');
  const entryText = entries[pkg].map((e) => readFileSync(path.join(src, e), 'utf8')).join('\n');
  for (const f of files) {
    const text = readFileSync(path.join(src, f), 'utf8');
    if (/\$[0-9A-Fa-f]{4}\b/.test(text)) problems.push(`${pkg}/${f}: ROM address annotation`);
    const ref = `'./${f.replace(/\.ts$/, '.js')}'`;
    if (!entries[pkg].includes(f) && !entryText.includes(ref))
      problems.push(`${pkg}/${f}: not exported from an entry point`);
    // The main entry never reaches render2d.
    if (/'@rosie-engine\/render2d'/.test(text) && (f === 'index.ts' || index.includes(ref)))
      problems.push(`${pkg}/${f}: reached from index.ts but imports render2d`);
    // Imports in code only: comments may show usage examples.
    const code = text.replace(/^\s*\/\/.*$/gm, '');
    for (const m of code.matchAll(/(?:from|import\()\s*'([^']+)'/g)) {
      const spec = m[1];
      if (spec.startsWith('.')) {
        const target = path.posix.normalize(path.posix.join(path.posix.dirname(f), spec));
        if (target.startsWith('..'))
          problems.push(`${pkg}/${f}: relative import leaves the package (${spec})`);
      } else if (!allowed[pkg].includes(spec)) problems.push(`${pkg}/${f}: imports ${spec}`);
    }
  }
}
assert.deepEqual(problems, []);
console.log(`PASS clean engine packages (${count} files)`);
