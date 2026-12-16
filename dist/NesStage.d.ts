import { Stage } from '@rosie-engine/render2d';
import { VirtualPpu } from './VirtualPpu.js';
import { PpuRenderOptions } from './PpuRenderer.js';
type Rgb = readonly number[];
type NesStageOptions = PpuRenderOptions & {
    layer?: number;
};
declare class NesStageDraw {
    private chrRevision;
    private tiles;
    private map;
    private readonly palette;
    private readonly sprites;
    private front;
    private behind;
    private pages;
    private pageKey;
    private readonly lineCount;
    private tileFrames;
    droppedSprites: number;
    sprite0Hit: {
        x: number;
        y: number;
    } | null;
    decodedPages: number;
    spritePath: 'images' | 'lines' | 'none';
    private lines;
    draw(ppu: VirtualPpu, system: readonly Rgb[], stage: Stage, o?: NesStageOptions): void;
    private drawLines;
    private drawBackground;
    private drawBand;
    private checkPages;
    private page;
    private decodePage;
    private spriteImages;
    private spriteCommands;
    private spritesFit;
    private frames;
    private tileset;
    private background;
}
export { NesStageDraw, NesStageOptions };
