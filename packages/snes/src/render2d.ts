// @rosie-engine/snes/render2d: the console's render2d side, in an entry of its own so a
// game that draws with the console's own renderer does not bundle render2d.
//
// drawSnesTo(snes, stage) draws the console's video state into a Stage as Stage commands
// (SnesStageDraw: the same pixels as snes.render()); useSnesRender2d(snes) makes
// snes.render() draw that way.
import { Stage } from '@rosie-engine/render2d';
import { SnesConsole } from './SnesConsole.js';
import { SnesStageDraw } from './SnesStage.js';

const draws = new WeakMap<SnesConsole, SnesStageDraw>();

// The translator drawSnesTo uses for a console: its droppedSprites describe the console's
// last drawSnesTo.
function snesStageDraw(snes: SnesConsole): SnesStageDraw {
  let d = draws.get(snes);
  if (!d) draws.set(snes, (d = new SnesStageDraw()));
  return d;
}

// Draws the console's current video state into a Stage of its size, between stage.begin()
// and stage.render(), with its hideLayers and spriteLimit; `layer` moves its commands.
function drawSnesTo(snes: SnesConsole, stage: Stage, o: { layer?: number } = {}): void {
  snesStageDraw(snes).draw(snes.ppu, stage, {
    hideLayers: snes.renderOptions.hideLayers,
    spriteLimit: snes.spriteLimit,
    spriteDropOrder: snes.spriteDropOrder,
    ...o,
  });
}

// Makes snes.render() draw through a Stage of the console's size (drawSnesTo), or, with
// `on` false, through the console's own renderer again.
function useSnesRender2d(snes: SnesConsole, on = true): void {
  if (!on) {
    snes.renderHook = null;
    return;
  }
  let stage: Stage | null = null;
  snes.renderHook = (frame) => {
    stage ??= new Stage(snes.width, snes.height);
    stage.begin();
    drawSnesTo(snes, stage);
    frame.set(stage.render());
  };
}

export { snesStageDraw, drawSnesTo, useSnesRender2d };
export { STYLE_SNES, STYLE_SNES_STRICT, STYLE_SNES_HIRES } from './SnesStyle.js';
export { SnesStageDraw, SnesStageOptions } from './SnesStage.js';
export { Rows as SnesStageRows, stageRows as snesStageRows } from './SnesStageRows.js';
export { SnesStageTiles } from './SnesStageTiles.js';
export { SnesStageOpt, OptPlane as SnesOptPlane } from './SnesStageOpt.js';
