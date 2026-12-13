// Runs test suites in parallel, one Node process each, as many at once as the machine has
// cores. With no flags: every synthetic engine suite under tests/synthetic (no game data;
// what `npm run coverage` measures).
//   --games   also every *.test.mjs under games/*/test and demos/*/test
//   --fast    leave out the golden suites (games/*/test/golden): for quick checks while
//             working; `npm test` and `npm run check` run them all
//   --jobs N  run at most N suites at once
// A suite passes when its process exits 0. Output: PASS or FAIL per suite with its time,
// the output of failed suites, then the count. Exits 1 when any suite failed.
import { existsSync, readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const games = args.includes('--games');
const fast = args.includes('--fast');
const jobsAt = args.indexOf('--jobs');
const jobs = jobsAt >= 0 ? Math.max(1, Number(args[jobsAt + 1]) || 1) : availableParallelism();

// Test files under dir (relative to the repository root), sorted.
const testsIn = (dir, keep) =>
  readdirSync(path.join(root, dir), { recursive: true })
    .map((f) => String(f).replaceAll('\\', '/'))
    .filter(keep)
    .sort()
    .map((f) => `${dir}/${f}`);

const suites = testsIn(
  'tests/synthetic',
  (f) => f.endsWith('.test.mjs') || f === 'library-slice-runner.mjs',
);
if (games)
  for (const g of readdirSync(path.join(root, 'games')).sort())
    suites.push(
      ...testsIn(
        `games/${g}/test`,
        (f) => f.endsWith('.test.mjs') && !(fast && f.startsWith('golden/')),
      ),
    );
// The demos' tests (bot replays and rules) run with the games.
if (games)
  for (const d of readdirSync(path.join(root, 'demos')).sort())
    if (existsSync(path.join(root, 'demos', d, 'test')))
      suites.push(...testsIn(`demos/${d}/test`, (f) => f.endsWith('.test.mjs')));

// The golden suites take longest (seconds each): start them first.
const golden = (f) => f.includes('/golden/');
suites.sort((a, b) => Number(golden(b)) - Number(golden(a)));

// Runs one suite; resolves with its exit code, output and time.
function run(file) {
  return new Promise((resolve) => {
    const start = performance.now();
    const child = spawn(process.execPath, [file], { cwd: root });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => resolve({ code, out, ms: performance.now() - start }));
  });
}

const start = performance.now();
let next = 0,
  failed = 0;
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;
async function worker() {
  while (next < suites.length) {
    const file = suites[next++];
    const r = await run(file);
    if (r.code === 0) console.log(`PASS ${file} (${secs(r.ms)})`);
    else {
      failed++;
      console.error(`FAIL ${file} (${secs(r.ms)})\n${r.out}`);
    }
  }
}
await Promise.all(Array.from({ length: Math.min(jobs, suites.length) }, worker));
const what = fast ? ' (golden suites left out)' : '';
console.log(
  `${suites.length - failed}/${suites.length} suites passed in ${secs(performance.now() - start)}${what}`,
);
process.exitCode = failed ? 1 : 0;
