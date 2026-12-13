// @rosie-engine/nes/render2d: the console's render2d side, in an entry of its own so a game
// that draws with the console's own renderer does not bundle render2d.
//
// drawNesTo(nes, stage) draws the console's video state into a Stage as Stage commands
// (NesStageDraw: the same pixels as nes.render()); useNesRender2d(nes) makes nes.render()
// draw that way. stageToNes goes the other way: a Stage frame to VirtualPpu state.
import { Stage } from '@rosie-engine/render2d';
import { NesConsole } from './NesConsole.js';
import { NesStageDraw } from './NesStage.js';

const draws = new WeakMap<NesConsole, NesStageDraw>();

// The translator drawNesTo uses for a console: its droppedSprites, sprite0Hit and
// spriteOverflow describe the console's last drawNesTo.
function nesStageDraw(nes: NesConsole): NesStageDraw {
  let d = draws.get(nes);
  if (!d) draws.set(nes, (d = new NesStageDraw()));
  return d;
}

// Draws the console's current video state into a Stage of its size, between stage.begin()
// and stage.render(), with its renderOptions and spriteLimit; `layer` moves its commands.
// Sets nes.sprite0Hit and nes.spriteOverflow.
function drawNesTo(nes: NesConsole, stage: Stage, o: { layer?: number } = {}): void {
  const d = nesStageDraw(nes);
  d.draw(nes.ppu, nes.systemPalette, stage, {
    ...nes.renderOptions,
    spriteLimit: nes.spriteLimit,
    ...o,
  });
  nes.sprite0Hit = d.sprite0Hit;
  nes.spriteOverflow = d.spriteOverflow;
}

// Makes nes.render() draw through a Stage of the console's size (drawNesTo), or, with
// `on` false, through the console's own renderer again.
function useNesRender2d(nes: NesConsole, on = true): void {
  if (!on) {
    nes.renderHook = null;
    return;
  }
  let stage: Stage | null = null;
  nes.renderHook = (frame) => {
    stage ??= new Stage(nes.width, nes.height);
    stage.begin();
    drawNesTo(nes, stage);
    frame.set(stage.render());
  };
}

export { nesStageDraw, drawNesTo, useNesRender2d };
export { NesStageDraw, NesStageOptions } from './NesStage.js';
export { NesLineDraw } from './NesStageLines.js';
export { nesTileset, chrTileset, tileFrame, nesPalette } from './NesAssets.js';
export { NES_COLORS, STYLE_NES, STYLE_NES_LOOSE, STYLE_NES_STRICT } from './NesStyle.js';
export { stageToNes, StageToNesResult, NES_SYSTEM_PALETTE } from './StageToNes.js';
