// Exactness checks for the transformed path (`node spikes/render2d-phase0/verify.mjs`):
// 180 degrees equals flipX + flipY, 90 degrees is a transpose, 2x scale is a 2x2 upscale,
// and an alpha of 8 over black halves each channel.
import { Stage, Image2d, rgba } from './stage.mjs';

const img = new Image2d(16, 16);
for (let i = 0; i < 256; i++) img.pixels[i] = rgba(i, (i * 7) & 255, (i * 13) & 255);
const frame = img.frame(0, 0, 16, 16);
const draw = (opts, size = 64) => {
  const s = new Stage(size, size);
  s.image(frame, 24, 24, opts);
  s.render();
  return s;
};
const at = (s, x, y) => s.pixels[y * s.width + x];
let fails = 0;
const check = (name, ok) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
  if (!ok) fails++;
};
const plain = draw({});
const flipped = draw({ flipX: true, flipY: true });
const turned180 = draw({ angle: 2048 });
check('180 degrees = flipX + flipY', flipped.pixels.every((p, i) => p === turned180.pixels[i]));
const turned90 = draw({ angle: 1024 });
let transpose = true;
for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if (at(turned90, 24 + 15 - y, 24 + x) !== at(plain, 24 + x, 24 + y)) transpose = false;
check('90 degrees (clockwise) is a transpose', transpose);
const big = draw({ scale: 512 });
let up = true;
for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) if (at(big, 16 + x, 16 + y) !== img.pixels[(y >> 1) * 16 + (x >> 1)]) up = false;
check('scale 512 is a 2x2 upscale about the centre', up);
const identity = draw({ angle: 4096 });
check('a full turn equals no turn', plain.pixels.every((p, i) => p === identity.pixels[i]));
const half = draw({ alpha: 8 });
const p = at(half, 30, 30), q = at(plain, 30, 30);
check('alpha 8 over black halves each channel', (p & 255) === (q & 255) >> 1 && ((p >>> 8) & 255) === ((q >>> 8) & 255) >> 1);
process.exitCode = fails ? 1 : 0;
