// Browser side of the spike: draws the scene at display rate, and on request checks the
// hash chains and runs the same benchmark table as run.mjs.
import { Stage } from './stage.mjs';
import { buildFrame } from './scene.mjs';
import { CHAINS, chain, frameCost, cases, NES_STYLE } from './bench.mjs';

const $ = (id) => document.getElementById(id);
const canvas = $('screen');
const ctx = canvas.getContext('2d');
let stage, image, key;
let frame = 0;
let costs = [];

function setup() {
  const [w, h] = $('size').value.split('x').map(Number);
  const style = $('style').value === 'nes' ? NES_STYLE : {};
  const k = `${w}x${h}:${$('style').value}`;
  if (k === key) return;
  key = k;
  stage = new Stage(w, h, style);
  canvas.width = w;
  canvas.height = h;
  image = ctx.createImageData(w, h);
  costs = [];
}

function tick() {
  setup();
  const t0 = performance.now();
  buildFrame(stage, frame++, { sprites: Number($('sprites').value), mix: $('mix').value });
  image.data.set(stage.render());
  const work = performance.now() - t0;
  ctx.putImageData(image, 0, 0);
  costs.push(work);
  if (costs.length === 60) {
    const s = costs.sort((a, b) => a - b);
    $('info').textContent = `${stage.width}x${stage.height} · ${stage.stats.commands} commands · ${s[30].toFixed(2)} ms median, ${s[57].toFixed(2)} ms p95 · rows dropped ${stage.stats.rowsDropped}`;
    costs = [];
  }
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);

$('check').addEventListener('click', () => {
  const t0 = performance.now();
  const lines = Object.keys(CHAINS).map((k) => {
    const h = chain(k);
    return `${k}: chain ${h} (${h === EXPECTED[k] ? 'matches Node' : 'DIFFERS from Node ' + EXPECTED[k]})`;
  });
  $('out').textContent = `${lines.join('\n')}\n${Math.round(performance.now() - t0)} ms`;
});

$('bench').addEventListener('click', () => {
  $('out').textContent = 'running…';
  setTimeout(() => {
    const now = () => performance.now();
    $('out').textContent = cases()
      .map((c) => 'frame ' + JSON.stringify(frameCost(now, c)))
      .join('\n');
  }, 50);
});
