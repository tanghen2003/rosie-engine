// The title: a Mode 7 flight over the sea in perspective, a dawn sky from HDMA writes to
// the backdrop color, haze added near the horizon with color math, and the logo as sprites.
import { fixedCos, fixedSin } from '@rosie-engine/core';
import {
  HdmaWrite,
  LAYER,
  VirtualSnesPpu,
  mixRgb15,
  mode7Perspective,
  rgb15,
} from '@rosie-engine/snes';
import { State } from '../sim/state.js';
import { Frame } from './frame.js';
import { BIG } from './assets.js';
import { loadTitle } from './console.js';

const HORIZON = 76;
const SKY_TOP = rgb15(24, 32, 96),
  SKY_MID = rgb15(200, 120, 136),
  SKY_LOW = rgb15(248, 200, 136);
const HAZE = rgb15(120, 96, 88);

// Screen positions of the logo letters (16x16 each).
function word(f: Frame, text: string, x: number, y: number, palette: number) {
  for (let i = 0; i < text.length; i++) {
    const g = BIG[text[i]!];
    if (g) f.image(g, x + i * 16, y, palette, { priority: 3 });
  }
}

function drawTitle(s: State, ppu: VirtualSnesPpu, f: Frame): HdmaWrite[] {
  loadTitle(ppu);
  const t = s.sceneT;
  // Fly a wide circle over the islands, heading along it.
  const a = (t * 3) & 4095;
  const radius = 300;
  const x = 512 + ((fixedCos(a) * radius) >> 16),
    y = 512 + ((fixedSin(a) * radius) >> 16);
  const persp = mode7Perspective({
    x,
    y,
    angle: (a + 2048) & 4095,
    height: 48,
    horizon: HORIZON,
    focal: 200,
    pictureWidth: ppu.width,
  });
  Object.assign(ppu.mode7, persp.regs);

  const hdma: HdmaWrite[] = [
    { line: 0, target: 'mainScreen', mask: LAYER.OBJ },
    { line: HORIZON + 1, target: 'mainScreen', mask: LAYER.BG1 | LAYER.OBJ },
  ];
  // Sky gradient in the backdrop color.
  for (let line = 0; line <= HORIZON; line += 2) {
    const k = Math.floor((line * 32) / HORIZON);
    const color = k < 16 ? mixRgb15(SKY_TOP, SKY_MID, k) : mixRgb15(SKY_MID, SKY_LOW, k - 16);
    hdma.push({ line, target: 'cgram', index: 0, color });
  }
  // Haze: add a warm grey that fades out over the first 56 lines below the horizon.
  ppu.colorMath.layers = LAYER.BG1;
  ppu.colorMath.subtract = false;
  ppu.colorMath.half = false;
  ppu.colorMath.subScreen = false;
  for (let d = 0; d < 64; d += 2) {
    const line = HORIZON + 1 + d;
    hdma.push({ line, target: 'fixedColor', color: mixRgb15(HAZE, 0, Math.min(16, d >> 2)) });
  }
  // Mode 7 matrix per line comes last on each line.
  const all = [...hdma, ...persp.hdma];

  // Logo: drops in over the first second, then "PRESS START" blinks.
  const drop = Math.max(0, 40 - t);
  word(f, 'SALTWIND', 64, 28 - drop, 0);
  word(f, 'SAGA', 96, 48 - drop, 0);
  if (t > 50 && (t >> 5) & 1) word(f, 'PRESS', 48, 168, 0);
  if (t > 50 && (t >> 5) & 1) word(f, 'START', 144, 168, 0);
  return all;
}

export { drawTitle, HORIZON };
