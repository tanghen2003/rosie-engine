// An optional layer over the screen that shows the NES attribute grid: the garden in 16x16
// blocks, each outlined in a colour for its background palette (0-3) and numbered. Within a
// block every tile shares one palette, which is why the jar's light grows in whole blocks.
// It reads the PPU's attribute tables and only draws on the page; the game never sees it.
import { TileLayer, VirtualPpu } from '@rosie-engine/nes';
import { SCREEN } from '../content/tuning.js';
import { State } from '../index.js';
import { planeRows } from '../present/world.js';

const SCALE = 3; // the overlay canvas is 768x720, for thin lines and legible numbers
const BLOCK = 16;
// Outline colours by palette: ground, bushes, sky, the jar's light (or the sun).
const COLOURS = ['#c88c4c', '#58d854', '#9a9aa8', '#3cf0e0'];

function drawOverlay(ctx: CanvasRenderingContext2D, ppu: VirtualPpu, s: State) {
  const { width, height } = ctx.canvas;
  ctx.clearRect(0, 0, width, height);
  const bg = new TileLayer(ppu);
  // The garden starts below the score line while it shows; the plane is 30 rows tall.
  const top = s.camY === 0 ? SCREEN.hudLines : 0;
  const shiftX = s.camX % BLOCK,
    shiftY = (((s.camY + top) % BLOCK) + BLOCK) % BLOCK;
  ctx.font = `bold ${4 * SCALE}px ui-monospace, Menlo, monospace`;
  ctx.textBaseline = 'top';
  ctx.lineWidth = 1;
  for (let y = top - shiftY; y < SCREEN.height; y += BLOCK) {
    const h = planeRows(s) * 8;
    const planeY = (((s.camY + y) % h) + h) % h;
    for (let x = -shiftX; x < SCREEN.width; x += BLOCK) {
      const p = bg.paletteAt((s.camX + x) >> 3, planeY >> 3);
      ctx.strokeStyle = ctx.fillStyle = COLOURS[p]!;
      ctx.globalAlpha = 0.55;
      ctx.strokeRect(x * SCALE + 1.5, y * SCALE + 1.5, BLOCK * SCALE - 3, BLOCK * SCALE - 3);
      ctx.globalAlpha = 0.9;
      ctx.fillText(String(p), x * SCALE + 4, Math.max(y, top) * SCALE + 4);
    }
  }
  ctx.globalAlpha = 1;
}

// `toggle` shows or hides the layer; `update` redraws it when shown.
function createAttributeOverlay(canvas: HTMLCanvasElement, toggle: HTMLInputElement) {
  const ctx = canvas.getContext('2d')!;
  const sync = () => {
    canvas.hidden = !toggle.checked;
    if (!toggle.checked) ctx.clearRect(0, 0, canvas.width, canvas.height);
  };
  toggle.addEventListener('change', sync);
  sync();
  return {
    update(ppu: VirtualPpu, s: State) {
      if (toggle.checked) drawOverlay(ctx, ppu, s);
    },
  };
}

export { createAttributeOverlay };
