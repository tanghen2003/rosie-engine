// Runs every *.test.mjs under test/.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('.', import.meta.url));
const files = fs
  .readdirSync(root, { recursive: true })
  .filter((f) => f.endsWith('.test.mjs'))
  .sort();
for (const f of files)
  process.stdout.write(execFileSync(process.execPath, [path.join(root, f)], { encoding: 'utf8' }));
console.log(`${files.length}/${files.length} game suites passed`);
