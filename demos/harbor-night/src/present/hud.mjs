// @ts-check
// Screen text in the 3x5 font, drawn straight into the framebuffer with a drop shadow,
// and the title, timer and result screens.
import { GLYPHS } from '../content/font.mjs';
import { rgb15 } from '../render3d/raster.mjs';

// Glyph rows as bit masks (bit 2 = left column), built once.
const MASKS = Object.fromEntries(
  Object.entries(GLYPHS).map(([ch, rows]) => [
    ch,
    rows.split(' ').map((r) => [...r].reduce((m, c) => (m << 1) | (c === '#' ? 1 : 0), 0)),
  ]),
);

const INK = rgb15(232, 236, 244),
  GOLD = rgb15(240, 196, 72),
  SHADOW = rgb15(4, 6, 12);

/** @param {import('../render3d/raster.mjs').Framebuffer} fb */
function dot(fb, x, y, s, color) {
  for (let j = 0; j < s; j++) {
    const yy = y + j;
    if (yy < 0 || yy >= fb.height) continue;
    const row = yy * fb.width;
    for (let i = 0; i < s; i++) if (x + i >= 0 && x + i < fb.width) fb.pixels[row + x + i] = color;
  }
}

// Width in pixels of a text at scale s.
const textWidth = (/** @type {string} */ text, s) => text.length * 4 * s - s;

/** Text at (x, y), scale s; x = 'center' centers it. */
function text(fb, str, x, y, s = 2, color = INK) {
  const left = x === 'center' ? (fb.width - textWidth(str, s)) >> 1 : x;
  for (const pass of [SHADOW, color])
    [...str].forEach((ch, k) => {
      const rows = MASKS[ch] ?? MASKS[' '],
        off = pass === SHADOW ? s : 0;
      rows.forEach((bits, ry) => {
        for (let rx = 0; rx < 3; rx++)
          if (bits & (4 >> rx)) dot(fb, left + (k * 4 + rx) * s + off, y + ry * s + off, s, pass);
      });
    });
}

// Halves the brightness of every pixel: behind the title and result text.
function dim(/** @type {import('../render3d/raster.mjs').Framebuffer} */ fb) {
  const p = fb.pixels;
  for (let i = 0; i < p.length; i++) p[i] = (p[i] >> 1) & 0x3def;
}

const clock = (/** @type {number} */ frames) => {
  const sec = Math.trunc(frames / 60);
  return `${Math.trunc(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
};

const RED = rgb15(244, 64, 48);

// The run's grade: by how often the harbour went on alert.
const rating = (/** @type {number} */ detections) =>
  detections === 0 ? 'GHOST' : detections <= 2 ? 'SHADOW' : 'LOUD';

/** @param {import('../render3d/raster.mjs').Framebuffer} fb @param {import('../sim/state.mjs').State} s */
function playHud(fb, s) {
  text(fb, clock(s.runFrames), 8, 8, 2);
  const right = (/** @type {string} */ str, y, color) =>
    text(fb, str, fb.width - 8 - textWidth(str, 2), y, 2, color);
  if (s.manifest) right('MANIFEST', 8, GOLD);
  else if (s.runFrames < 240) text(fb, 'FIND THE MANIFEST', 'center', 24, 2);
  if (s.player.crouch) right('LOW', 22, INK);
  if (s.alarm && (s.frame >> 3) & 1) text(fb, 'ALERT', 'center', 8, 2, RED);
}

/** @param {import('../render3d/raster.mjs').Framebuffer} fb @param {import('../sim/state.mjs').State} s */
function drawHud(fb, s) {
  if (s.phase === 'title') {
    dim(fb);
    text(fb, 'HARBOR NIGHT', 'center', 60, 4, GOLD);
    text(fb, 'TAKE THE MANIFEST', 'center', 100, 2);
    text(fb, 'LEAVE BY THE NORTH GATE', 'center', 116, 2);
    if ((s.frame >> 5) & 1) text(fb, 'PRESS ENTER', 'center', 160, 2);
  } else if (s.phase === 'play') playHud(fb, s);
  else if (s.phase === 'caught') {
    playHud(fb, s);
    dim(fb);
    text(fb, 'CAUGHT', 'center', 90, 4, RED);
    text(fb, 'BACK TO THE CHECKPOINT', 'center', 130, 2);
  } else {
    dim(fb);
    text(fb, 'OUT OF THE HARBOR', 'center', 50, 3, GOLD);
    text(fb, `TIME ${clock(s.runFrames)}`, 'center', 90, 2);
    text(fb, `ALERTS ${s.detections}   CAUGHT ${s.caught}`, 'center', 110, 2);
    text(fb, `RATING ${rating(s.detections)}`, 'center', 134, 3, GOLD);
    text(fb, 'ENTER: AGAIN', 'center', 180, 2);
  }
}

export { drawHud, text, clock, rating };
