import { type Stage } from '@rosie-engine/render2d';
import { VirtualPpu } from './VirtualPpu.js';
type Rgb = readonly number[];
type StageToNesResult = {
    ok: true;
    ppu: VirtualPpu;
} | {
    ok: false;
    reasons: string[];
    ppu?: undefined;
};
declare const NES_SYSTEM_PALETTE: readonly Rgb[];
declare function stageToNes(stage: Stage): StageToNesResult;
export { stageToNes, StageToNesResult, NES_SYSTEM_PALETTE };
