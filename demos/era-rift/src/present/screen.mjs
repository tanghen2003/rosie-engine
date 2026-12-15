// @ts-check
// The picture: three consoles drawn from one state, put together on a render2d Stage. The
// Stage has no style of its own, as a rule there (a palette, say) would apply to all three.
import { Stage } from '@rosie-engine/render2d';
import { BAND, H, W } from '../content/room.mjs';
import { CAST, PARTS } from '../content/cast.mjs';
import { look } from './look.mjs';
import { NesView } from './nes.mjs';
import { SnesView } from './snes.mjs';
import { PolyView } from './poly.mjs';

// The rift's edge on row y: a jagged line that crawls upward. It stays within 3 pixels.
function edgeAt(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ t) {
  const k = (y * 5 + t * 3) % 48;
  return x + (Math.abs(k - 24) >> 2) - 3 + ((y + (t >> 2)) & 4 ? 1 : 0) - ((y * 3) & 1);
}

// A console's picture up to an edge: transparent past it, with a bright line along it.
// Only the first H rows are used (the NES picture is 16 rows taller than the room).
class LeftOf {
  width = W;
  height = H;
  pixels = new Uint8ClampedArray(W * H * 4);
  words = new Uint32Array(this.pixels.buffer);
  edge = 0;
  t = 0;

  constructor(/** @type {import('@rosie-engine/core').RasterOutput} */ source) {
    this.source = source;
  }

  render() {
    this.pixels.set(this.source.render().subarray(0, this.pixels.length));
    for (let y = 0; y < H; y++) {
      const e = edgeAt(this.edge, y, this.t),
        row = y * W;
      this.words.fill(0, row + Math.max(0, Math.min(W, e)), row + W);
      for (const [x, c] of [
        [e - 3, 0xffd8a040],
        [e - 2, 0xfff8f0c0],
        [e - 1, 0xffffffff],
      ])
        if (x >= 0 && x < W) this.words[row + x] = c; // ABGR
    }
    return this.pixels;
  }
}

// One part of a mixed picture: a view's picture with its key color made transparent.
class Cutout {
  width = W;
  height = H;
  pixels = new Uint8ClampedArray(W * H * 4);
  words = new Uint32Array(this.pixels.buffer);

  constructor(/** @type {NesView | SnesView | PolyView} */ view) {
    this.view = view;
  }

  render() {
    this.pixels.set(this.view.output.render().subarray(0, this.pixels.length));
    const { words, view } = this;
    for (let i = 0; i < words.length; i++) if (words[i] === view.key) words[i] = 0;
    return this.pixels;
  }
}

class EraScreen {
  width = W;
  height = H;
  nes = new NesView();
  snes = new SnesView();
  poly = new PolyView();
  stage = new Stage(W, H);
  nesPart = new LeftOf(this.nes.output);
  snesPart = new LeftOf(this.snes.output);
  cutouts = PARTS.map((part) => ({ part, cutout: new Cutout(this[CAST[part]]) }));

  present(/** @type {import('../sim/rules.mjs').State} */ s) {
    const l = look(s);
    this.stage.begin();
    if (s.mixed) this.drawMixed(l);
    else this.drawRift(l, s.rift);
  }

  // Three whole pictures, the upper two cut off at the rift.
  drawRift(/** @type {import('./look.mjs').Look} */ l, /** @type {number} */ rift) {
    this.nes.present(l);
    this.snes.present(l);
    this.poly.present(l);
    const { stage, nesPart, snesPart } = this;
    nesPart.t = snesPart.t = l.t;
    snesPart.edge = rift;
    nesPart.edge = rift - BAND;
    stage.output(this.poly.output, 0, 0);
    stage.output(snesPart, 0, 0);
    stage.output(nesPart, 0, 0);
  }

  // One picture, each part drawn by the era CAST gives it. output() copies the picture at
  // once, so one console can draw two parts in turn.
  drawMixed(/** @type {import('./look.mjs').Look} */ l) {
    for (const { part, cutout } of this.cutouts) {
      cutout.view.present(l, [part]);
      this.stage.output(cutout, 0, 0);
    }
  }

  render() {
    return this.stage.render();
  }
}

export { EraScreen, edgeAt };
