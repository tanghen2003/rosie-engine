// Builds the playable site for GitHub Pages into dist-site/: every game and demo as its own
// self-contained page (dist-site/<name>/index.html, from its build.mjs), a still picture of
// each, and a front page that links them. `npm run site` runs it; the Pages workflow deploys
// the folder. It runs `tsc -b` itself first, so the pages use the current packages.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = path.join(root, 'dist-site');
const SOURCE = 'https://github.com/tanghen2003/rosie-engine/tree/main';

// The pages, in the order the front page shows them. `dir` holds the build.mjs; `picture`
// is a still from docs/media, if there is one.
const GROUPS = [
  {
    title: 'Games',
    items: [
      [
        'lumen-spire',
        'games/lumen-spire',
        'Lumen Spire',
        'Virtual NES',
        'Climb a tower ahead of a rising darkness: one-way ledges, an object table, golden tapes.',
        'lumen-spire-1.png',
      ],
      [
        'saltwind-saga',
        'games/saltwind-saga',
        'Saltwind Saga',
        'Virtual SNES',
        'A short JRPG: a Mode 7 title, towns, and battles on speed gauges.',
        'saltwind-saga-1.png',
      ],
      [
        'glowmoth-hollow',
        'games/glowmoth-hollow',
        'Glowmoth Hollow',
        'render2d',
        'A platformer on a free 2D Stage with NES-style rules: parallax, a camera, checkpoints.',
        'glowmoth-hollow-2.png',
      ],
      [
        'firefly-night',
        'games/firefly-night',
        'Firefly Night',
        'Virtual NES, limits on',
        'Catch fireflies as the night fills up: flicker, slowdown and palette blocks you can switch off.',
        'firefly-night-1.png',
      ],
    ],
  },
  {
    title: '32-bit demos',
    items: [
      [
        'harbor-night',
        'demos/harbor-night',
        'Harbor Night',
        'poly',
        'A 3D stealth run past guards and searchlights, with a hardware panel and a view of video memory.',
        'harbor-night-1.png',
      ],
      [
        'lantern-duel',
        'demos/lantern-duel',
        'Lantern Duel',
        'poly',
        'A 3D fighting game against the CPU: keyframed figures, blocking, a fireball motion.',
        'lantern-duel-1.png',
      ],
      [
        'cinder-tide',
        'demos/cinder-tide',
        'Cinder Tide',
        'poly, 2D',
        'A side-scrolling shooter with 256-color sprites, added lasers and turning bosses.',
        'cinder-tide-1.png',
      ],
      [
        'moonlit-gallery',
        'demos/moonlit-gallery',
        'Moonlit Gallery',
        'poly',
        'A museum of the era’s 3D limits: nine exhibits, each with modes to switch and compare.',
        'moonlit-gallery-1.png',
      ],
      [
        'saffron-run',
        'demos/saffron-run',
        'Saffron Run',
        'quad',
        'Two laps of a desert trail: quads over an endless rotation plane, with music on the sound unit.',
        'saffron-run-1.png',
      ],
    ],
  },
  {
    title: 'Smaller demos and tests',
    items: [
      [
        'era-rift',
        'demos/era-rift',
        'Era Rift',
        'NES, SNES and poly',
        'One game drawn by three consoles at once, split by a rift you move.',
        null,
      ],
      [
        'wide-picture',
        'demos/wide-picture',
        'Wide picture',
        'Virtual NES',
        'The NES picture grown up to 640 x 360: the pixels stay the same size and you see further.',
        null,
      ],
      [
        'render2d-webgl',
        'demos/render2d-webgl',
        'render2d: software and WebGL',
        'Test page',
        'The same Stage frames drawn in software and by StageGl, compared pixel by pixel and timed.',
        null,
      ],
      [
        'gpu-present',
        'demos/gpu-present',
        'Console pictures on the GPU',
        'Experiment',
        'Console pictures shown by a 2D canvas and by WebGL2, checked and timed.',
        null,
      ],
    ],
  },
];

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// A link back to the front page, pinned to the top right corner so it takes no room in the
// page's own layout (some pages lay out the body as a grid).
const BACK_LINK =
  '<a href="../" style="position:fixed;top:8px;right:8px;z-index:1000;padding:4px 10px;' +
  'border-radius:999px;background:#000a;color:#f8c048;font:600 13px/1.4 system-ui,sans-serif;' +
  'text-decoration:none">&larr; All games</a>';

// Builds one page with its own build.mjs and copies it into the site, with the back link
// added after the opening <body> tag.
function buildPage([name, dir]) {
  execFileSync(process.execPath, [path.join(root, dir, 'build.mjs')], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const html = fs.readFileSync(path.join(root, dir, 'dist-web', 'index.html'), 'utf8');
  const body = /<body[^>]*>/i.exec(html);
  if (!body) throw Error(`${dir}: the page has no <body> tag`);
  const at = body.index + body[0].length;
  fs.mkdirSync(path.join(out, name), { recursive: true });
  fs.writeFileSync(
    path.join(out, name, 'index.html'),
    html.slice(0, at) + BACK_LINK + html.slice(at),
  );
  return html.length;
}

function card([name, dir, title, output, text, picture]) {
  const img = picture
    ? `<img src="media/${picture}" alt="${esc(title)}" loading="lazy" width="256" height="240">`
    : `<div class="blank">${esc(title)}</div>`;
  return `<article>
  <a class="shot" href="${name}/">${img}</a>
  <div class="body">
    <h3><a href="${name}/">${esc(title)}</a></h3>
    <p class="out">${esc(output)}</p>
    <p>${esc(text)}</p>
    <p class="links"><a href="${name}/">Play</a> <a href="${SOURCE}/${dir}">Source</a></p>
  </div>
</article>`;
}

function frontPage() {
  const sections = GROUPS.map(
    (g) =>
      `<section><h2>${esc(g.title)}</h2><div class="grid">${g.items.map(card).join('\n')}</div></section>`,
  ).join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>ROSIE: games that replay exactly</title>
<meta name="description" content="Games and demos made with ROSIE, a deterministic TypeScript engine for browser games: virtual NES and SNES, a free 2D renderer, and 32-bit style 3D and quads.">
<style>
:root{color-scheme:dark;--bg:#0b0a14;--panel:#15131f;--line:#ffffff1a;--ink:#ece8f4;--dim:#a49cb8;--gold:#f8c048}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,sans-serif}
main{max-width:1120px;margin:0 auto;padding:40px 20px 64px}
h1{font:700 clamp(30px,5vw,44px)/1.1 ui-monospace,monospace;letter-spacing:.04em;margin:0;color:var(--gold)}
.lead{max-width:68ch;color:var(--dim);margin:12px 0 0}
h2{font:700 15px ui-monospace,monospace;letter-spacing:.08em;text-transform:uppercase;color:var(--gold);margin:44px 0 14px}
a{color:var(--gold)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:16px}
article{background:var(--panel);border:1px solid var(--line);border-radius:12px;overflow:hidden;display:flex;flex-direction:column}
.shot{display:block;background:#000;aspect-ratio:16/15}
.shot img{width:100%;height:100%;object-fit:cover;image-rendering:pixelated;display:block}
.blank{height:100%;display:grid;place-items:center;font:700 18px ui-monospace,monospace;color:var(--dim);background:repeating-linear-gradient(45deg,#15131f 0 10px,#1b1828 10px 20px)}
.body{padding:12px 16px 16px;display:flex;flex-direction:column;flex:1}
h3{margin:0;font-size:18px}
h3 a{color:var(--ink);text-decoration:none}
.out{margin:2px 0 8px;font:13px ui-monospace,monospace;color:var(--gold)}
.body p{margin:0 0 8px;font-size:15px;color:var(--dim)}
.links{margin-top:auto!important;display:flex;gap:16px;font-weight:600}
footer{margin-top:48px;color:var(--dim);font-size:14px}
</style>
</head>
<body>
<main>
<h1>ROSIE</h1>
<p class="lead">Games and demos made with ROSIE, a TypeScript engine for browser games that
replay exactly, frame for frame, on any machine. The games record every frame's input, and
their <b>Verify</b> button plays the session again and compares every state hash. Play with
the keyboard; most games and demos also take a gamepad, and some have touch buttons.</p>
${sections}
<footer><p>Engine, games and demos: <a href="https://github.com/tanghen2003/rosie-engine">source on GitHub</a>, MIT licence.
Not affiliated with any console maker.</p></footer>
</main>
</body>
</html>
`;
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'media'), { recursive: true });
execFileSync('npx', ['tsc', '-b'], { cwd: root, stdio: 'inherit' });
for (const g of GROUPS)
  for (const item of g.items) {
    const size = buildPage(item);
    if (item[5])
      fs.copyFileSync(path.join(root, 'docs/media', item[5]), path.join(out, 'media', item[5]));
    console.log(`${item[0].padEnd(16)} ${(size / 1024).toFixed(0)} kB`);
  }
fs.writeFileSync(path.join(out, 'index.html'), frontPage());
fs.writeFileSync(path.join(out, '.nojekyll'), '');
console.log(`dist-site/ ready: ${GROUPS.reduce((n, g) => n + g.items.length, 0)} pages`);
