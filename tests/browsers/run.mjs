// Replays the games' golden tapes in real browsers (Chromium, Firefox and WebKit, through
// Playwright) and checks that every frame matches the recording made under Node. This shows
// that the engine's determinism holds across JavaScript engines, not only under V8.
// Run after `tsc -b`: `npm run test:browsers`. The browsers come from
// `npx playwright install chromium firefox webkit`.
// It also checks the WebGL backend's picture, and that it survives a lost context.
//   --browser NAME   run in one browser only (chromium, firefox or webkit)
//   --check NAME     run one check only (e.g. StageGl)
// Output: PASS or FAIL per browser and game with its frames and time. Exits 1 on any failure.
import { build } from 'esbuild';
import { chromium, firefox, webkit } from 'playwright';
import { fileURLToPath } from 'node:url';

const ALL = { chromium, firefox, webkit };
const args = process.argv.slice(2);
const only = args.includes('--browser') ? args[args.indexOf('--browser') + 1] : null;
if (only && !ALL[only]) {
  console.error(`unknown browser ${only}: use chromium, firefox or webkit`);
  process.exit(2);
}
const onlyCheck = args.includes('--check') ? args[args.indexOf('--check') + 1] : null;
const browsers = only ? [only] : Object.keys(ALL);

// Bundles harness.mjs for the browser. The capture modules write golden.json only when run
// from the command line: process.argv is empty here, so node:fs and import.meta.url (given
// stand-ins for the bundle) are never reached.
async function bundle() {
  const out = await build({
    entryPoints: [fileURLToPath(new URL('./harness.mjs', import.meta.url))],
    bundle: true,
    format: 'iife',
    target: 'es2020',
    platform: 'browser',
    write: false,
    define: { 'process.argv': '[]', 'import.meta.url': '"http://localhost/"' },
    plugins: [
      {
        name: 'no-node-fs',
        setup(b) {
          b.onResolve({ filter: /^node:fs$/ }, () => ({ path: 'fs', namespace: 'stub' }));
          b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: 'export default {}' }));
        },
      },
    ],
  });
  return out.outputFiles[0].text;
}

// Where a difference is: in a tape, or in the WebGL check's picture.
function where(d) {
  if (!d.step) return `seed ${d.seed}, first difference at frame ${d.frame}`;
  return d.x === undefined ? d.step : `${d.step}, at ${d.x},${d.y}`;
}
const secs = (ms) => `${(ms / 1000).toFixed(1)}s`;

// Runs every check in one browser. Resolves with the number of failed checks.
async function runIn(name, script) {
  const browser = await ALL[name].launch();
  let failed = 0;
  try {
    const page = await browser.newPage();
    await page.addScriptTag({ content: script });
    const version = browser.version();
    const checks = await page.evaluate(() => globalThis.rosieGolden.names);
    for (const check of checks.filter((c) => !onlyCheck || c === onlyCheck)) {
      const r = await page.evaluate((c) => globalThis.rosieGolden.runCheck(c), check);
      const label = `${name} ${version}: ${r.name}`;
      if (r.skipped) console.log(`SKIP ${label}: ${r.skipped}`);
      else if (!r.diff) console.log(`PASS ${label} (${r.frames} frames, ${secs(r.ms)})`);
      else {
        failed++;
        const d = r.diff;
        console.error(`FAIL ${label}: ${where(d)}\n  want ${d.expected}\n  got  ${d.actual}`);
      }
    }
  } finally {
    await browser.close();
  }
  return failed;
}

const start = performance.now();
const script = await bundle();
const failed = (await Promise.all(browsers.map((b) => runIn(b, script)))).reduce((a, b) => a + b);
const total = `${browsers.length} browser(s) in ${secs(performance.now() - start)}`;
if (failed) {
  console.error(`${failed} check(s) failed across ${total}`);
  process.exit(1);
}
console.log(`all checks passed across ${total}`);
