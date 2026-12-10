// Runs every synthetic suite under tests/synthetic. No game data is used.
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const dir = new URL('./synthetic/', import.meta.url);
const suites = readdirSync(dir)
  .filter((f) => f.endsWith('.test.mjs') || f === 'library-slice-runner.mjs')
  .sort();
let failed = 0;
for (const s of suites) {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL(s, dir))], { encoding: 'utf8' });
  if (r.status === 0) console.log(`PASS ${s}`);
  else {
    failed++;
    console.error(`FAIL ${s}\n${r.stdout}${r.stderr}`);
  }
}
console.log(`${suites.length - failed}/${suites.length} suites passed`);
process.exitCode = failed ? 1 : 0;
