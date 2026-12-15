// Runs the comparison page in real browsers (Playwright): the pixel check in each, and the
// timing in Chromium at full speed and with the CPU slowed 6 times. Run after
// `npm run build:gpu-present`: `node demos/gpu-present/measure.mjs`.
//   --browser NAME   one browser only (chromium, firefox or webkit)
//   --headed         with windows
// Exits 1 when any pixel differs. The page is served cross-origin isolated, which gives
// performance.now() its finest steps.
import { createServer } from 'node:http';
import fs from 'node:fs';
import { chromium, firefox, webkit } from 'playwright';

const ALL = { chromium, firefox, webkit };
const args = process.argv.slice(2);
const only = args.includes('--browser') ? args[args.indexOf('--browser') + 1] : null;
if (only && !ALL[only]) {
  console.error(`unknown browser ${only}: use chromium, firefox or webkit`);
  process.exit(2);
}
const html = fs.readFileSync(new URL('dist-web/index.html', import.meta.url));
const server = createServer((_req, res) => {
  res.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-embedder-policy': 'require-corp',
  });
  res.end(html);
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const url = `http://127.0.0.1:${server.address().port}/?manual`;

const ms = (n) => n.toFixed(3).padStart(7);
function printTimes(label, times) {
  console.log(`\n${label}: main-thread ms per frame, mean (p99 of the total)`);
  for (const t of times)
    console.log(
      `  ${t.name.padEnd(20)} ${t.way.padEnd(4)} convert ${ms(t.convert.mean)}  show ${ms(t.show.mean)}  total ${ms(t.total.mean)} (${t.total.p99.toFixed(2)})`,
    );
}

let failed = 0;
for (const name of only ? [only] : Object.keys(ALL)) {
  const browser = await ALL[name].launch({
    headless: !args.includes('--headed'),
    // Chromium's usual headless build has a software GPU, which would spoil the timing.
    ...(name === 'chromium' && { channel: 'chromium', args: ['--enable-gpu'] }),
  });
  try {
    const page = await browser.newPage();
    page.on('pageerror', (e) => (failed++, console.error(`FAIL ${name}: ${e.message}`)));
    await page.goto(url);
    const gpu = await page.evaluate(() => globalThis.gpuPresent.renderer());
    console.log(`\n${name} ${browser.version()}, GPU: ${gpu}`);
    for (const c of await page.evaluate(() => globalThis.gpuPresent.check(300))) {
      if (c.pixels) failed++;
      console.log(
        `${c.pixels ? 'FAIL' : 'PASS'} ${c.name}: ${c.pixels} pixels differ in ${c.frames} frames`,
      );
    }
    if (name !== 'chromium') continue;
    if (/swiftshader/i.test(gpu)) console.log('NOTE: a software GPU, so the times mean little');
    const time = () => page.evaluate(() => globalThis.gpuPresent.time(300));
    printTimes('full speed', await time());
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
    printTimes('CPU slowed 6 times', await time());
  } catch (e) {
    failed++;
    console.error(`FAIL ${name}: ${e.message}`);
  } finally {
    await browser.close();
  }
}
server.close();
process.exitCode = failed ? 1 : 0;
