import { Stage } from '@rosie-engine/render2d';
import { VirtualPpu } from './VirtualPpu.js';
import { PpuRenderOptions } from './PpuRenderer.js';
type Rgb = readonly number[];
declare class NesLineDraw {
    private images;
    private cursor;
    private readonly sprites;
    private readonly colors;
    droppedSprites: number;
    sprite0Hit: {
        x: number;
        y: number;
    } | null;
    draw(ppu: VirtualPpu, system: readonly Rgb[], stage: Stage, perLine: number, base: number, o: PpuRenderOptions): void;
    private imagesFor;
    private colorsAt;
    private spriteRow;
}
export { NesLineDraw };
