// StageGl on a real WebGL2 context, in the page (harness.mjs runs it as one more check). The
// picture must match the software renderer's, and must come back after the browser loses
// the context (a GPU reset, or too many contexts), here forced with WEBGL_lose_context.
// The scene uses only drawing that both backends promise to draw alike.
import {
  Image2d,
  IndexedImage,
  Palette,
  Stage,
  StageGl,
  rgba,
  tileMap,
  tileset,
} from '@rosie-engine/render2d';

const W = 64;
const H = 48;
const COLORS = [rgba(0, 0, 0), rgba(250, 200, 40), rgba(30, 90, 220), rgba(240, 240, 240)];

function makeScene() {
  const image = new Image2d(
    8,
    8,
    Uint32Array.from({ length: 64 }, (_, i) => rgba(i * 4, 255 - i * 3, 80)),
  );
  const indexed = new IndexedImage(
    8,
    8,
    Uint8Array.from({ length: 64 }, (_, i) => i % 4),
  );
  const palette = new Palette(COLORS);
  const tiles = tileset(image, 8);
  const map = tileMap(
    8,
    6,
    Array.from({ length: 48 }, (_, i) => i % 2),
  );
  return {
    image,
    draw(stage, t) {
      stage.begin(rgba(10, 20, 40 + t));
      stage.tilemap(tiles, map, { scrollX: t });
      stage.image(image.frame(), 4 + t, 5);
      stage.image(indexed.frame(), 30, 9 + t, { palette });
      stage.rect(50, 30, 9, 7, rgba(200, 10, 60));
    },
  };
}

// The first pixel where two RGBA pictures differ, or null.
function pixelDifference(want, got) {
  for (let i = 0; i < want.length; i += 4)
    for (let c = 0; c < 3; c++)
      if (want[i + c] !== got[i + c]) {
        const at = (a) => `rgb(${a[i]}, ${a[i + 1]}, ${a[i + 2]})`;
        const p = i / 4;
        return { x: p % W, y: Math.floor(p / W), expected: at(want), actual: at(got) };
      }
  return null;
}

// What the canvas itself shows (top row first), not StageGl's own copy.
function canvasPixels(canvas) {
  const copy = new OffscreenCanvas(W, H).getContext('2d');
  copy.drawImage(canvas, 0, 0);
  return copy.getImageData(0, 0, W, H).data;
}

const event = (canvas, name) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`no ${name} event`)), 5000);
    canvas.addEventListener(
      name,
      () => {
        clearTimeout(timer);
        setTimeout(resolve); // after every other listener
      },
      { once: true },
    );
  });

// Resolves with the number of pictures compared and the first difference (or null).
async function checkStageGl() {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  let backend = StageGl.create(canvas);
  if (!backend) return { skipped: 'no WebGL2 here' };
  const { gl } = backend;
  const scene = makeScene();
  const stage = new Stage(W, H);
  const reference = new Stage(W, H);
  let frames = 0;
  let diff = null;
  const compare = (step, t, pixels) => {
    scene.draw(reference, t);
    const d = pixelDifference(reference.render(), pixels);
    const error = gl.getError();
    frames++;
    if (d) diff ??= { step, ...d };
    else if (error) diff ??= { step, expected: 'no WebGL error', actual: `error ${error}` };
  };
  const show = (step, t) => {
    scene.draw(stage, t);
    backend.draw(stage);
    compare(step, t, backend.readPixels());
    compare(`${step}, on the canvas`, t, canvasPixels(canvas));
  };
  show('first picture', 0);
  const extension = gl.getExtension('WEBGL_lose_context');
  for (const round of [1, 2]) {
    const lost = event(canvas, 'webglcontextlost');
    extension.loseContext();
    await lost;
    gl.getError(); // CONTEXT_LOST_WEBGL, reported once
    scene.draw(stage, round); // the game goes on meanwhile
    backend.draw(stage);
    scene.image.pixels[0] = rgba(round, 2, 3);
    backend.refresh(scene.image);
    const restored = event(canvas, 'webglcontextrestored');
    extension.restoreContext();
    await restored;
    compare(`restored (${round}), before the next draw`, round, canvasPixels(canvas));
    show(`restored (${round})`, round + 3);
  }
  backend = new StageGl(gl);
  show('a second StageGl on the canvas', 7);
  return { frames, diff };
}

export { checkStageGl };
