// The render2d translation of a frame with line writes (VirtualPpu.lineWrites), with the
// same pixels as PpuRenderer.
//
// Mask, pattern table and palette changes from a line on do not fit NesStageDraw's usual
// commands (pages per scroll band, one image per sprite), so such a frame is picked line
// by line, as the PPU does:
// - Background: nesBackgroundLine with each line's registers into an IndexedImage the size
//   of the picture (palette RAM index 1..15, 0 transparent), so hidden lines and left-8
//   clipping are already in its pixels.
// - Sprites: nesSpriteLine with each line's registers into two such images, one in front of
//   the background and one behind it; sprite-0 hit against the background image's pixels.
// - Colours: one Palette of the top line's 32 colours (greyscale and emphasis applied), and
//   paletteLines for every colour that changes further down. The backdrop is one rect per
//   run of rows with the same colour.
// Layers as NesStageDraw: backdrop base - 2, sprites behind base - 1, background base,
// sprites in front base + 1.
import { IndexedImage, Palette, rgba, paletteLines } from '@rosie-engine/render2d';
import { maskedColor } from './NesEmphasis.js';
import { newSpriteLine, nesSpriteLine, nesBackgroundLine, LINE_INDEX, LINE_BEHIND, LINE_ZERO, } from './PpuRenderer.js';
class NesLineDraw {
    constructor() {
        this.images = null;
        this.cursor = null;
        this.sprites = newSpriteLine();
        this.colors = new Uint32Array(32);
        this.droppedSprites = 0;
        this.sprite0Hit = null;
    }
    draw(ppu, system, stage, perLine, base, o) {
        const W = ppu.width, H = ppu.height;
        const im = this.imagesFor(W, H);
        this.droppedSprites = 0;
        this.sprite0Hit = null;
        const regs = (this.cursor ?? (this.cursor = ppu.newLineCursor())).start(ppu);
        const changes = [];
        this.colorsAt(0, regs, system, changes);
        const palette = new Palette(this.colors);
        changes.length = 0;
        const backdrop = [];
        for (let y = 0; y < H; y++) {
            if (regs.advance(y))
                this.colorsAt(y, regs, system, changes);
            backdrop.push(this.colors[0]);
            const s = o.scanlineScroll?.(y) ?? ppu.scrollAt(y);
            const bg = im.bg.indices.subarray(y * W, y * W + W);
            nesBackgroundLine(ppu, y, s.x, s.y, W, bg, regs);
            this.droppedSprites += nesSpriteLine(ppu, y, perLine, W, this.sprites, regs);
            this.spriteRow(y, W, bg, regs.mask.showBackground, im);
        }
        drawBackdrop(stage, backdrop, W, base);
        const opts = {
            palette,
            paletteLines: changes.length ? paletteLines(changes) : undefined,
            live: true,
            sprite: false,
        };
        stage.image(im.behind.frame(), 0, 0, { ...opts, layer: base - 1 });
        stage.image(im.bg.frame(), 0, 0, { ...opts, layer: base });
        stage.image(im.front.frame(), 0, 0, { ...opts, layer: base + 1 });
    }
    imagesFor(W, H) {
        if (!this.images || this.images.bg.width !== W || this.images.bg.height !== H)
            this.images = {
                bg: new IndexedImage(W, H),
                front: new IndexedImage(W, H),
                behind: new IndexedImage(W, H),
            };
        return this.images;
    }
    // Records the colours that differ from the current ones from `line` on.
    colorsAt(line, regs, system, changes) {
        for (let i = 0; i < 32; i++) {
            const c = maskedColor(system, regs.palette[i], regs.mask), color = rgba(c[0], c[1], c[2]);
            if (this.colors[i] === color)
                continue;
            this.colors[i] = color;
            changes.push({ line, index: i, color });
        }
    }
    // Splits the line's sprite pixels into the front and behind images; sprite-0 hit.
    spriteRow(y, W, bg, bgOn, im) {
        const sp = this.sprites, row = y * W, front = im.front.indices, behind = im.behind.indices;
        front.fill(0, row, row + W);
        behind.fill(0, row, row + W);
        for (let x = sp.from; x < sp.to; x++) {
            const p = sp.pixels[x];
            if (!p)
                continue;
            if (p & LINE_ZERO && bgOn && bg[x] && x !== W - 1 && !this.sprite0Hit)
                this.sprite0Hit = { x, y };
            if (p & LINE_BEHIND)
                behind[row + x] = p & LINE_INDEX;
            else
                front[row + x] = p & LINE_INDEX;
        }
    }
}
// One rect per run of rows with the same backdrop colour.
function drawBackdrop(stage, colors, W, base) {
    for (let y = 0; y < colors.length;) {
        let end = y + 1;
        while (end < colors.length && colors[end] === colors[y])
            end++;
        stage.rect(0, y, W, end - y, colors[y], { layer: base - 2 });
        y = end;
    }
}
export { NesLineDraw };
