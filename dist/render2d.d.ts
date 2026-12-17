import { Stage } from '@rosie-engine/render2d';
import { NesConsole } from './NesConsole.js';
import { NesStageDraw } from './NesStage.js';
declare function nesStageDraw(nes: NesConsole): NesStageDraw;
declare function drawNesTo(nes: NesConsole, stage: Stage, o?: {
    layer?: number;
}): void;
declare function useNesRender2d(nes: NesConsole, on?: boolean): void;
export { nesStageDraw, drawNesTo, useNesRender2d };
export { NesStageDraw, NesStageOptions } from './NesStage.js';
export { NesLineDraw } from './NesStageLines.js';
export { nesTileset, chrTileset, tileFrame, nesPalette } from './NesAssets.js';
export { NES_COLORS, STYLE_NES, STYLE_NES_LOOSE, STYLE_NES_STRICT } from './NesStyle.js';
export { stageToNes, StageToNesResult, NES_SYSTEM_PALETTE } from './StageToNes.js';
