import { PpuControl, PpuMask } from './VirtualPpu.js';
import type { ChrBanks } from './ChrBanks.js';
type PpuLineWrite = {
    line: number;
    target: 'mask';
    mask: Partial<PpuMask>;
} | {
    line: number;
    target: 'control';
    backgroundTable?: number;
    spriteTable?: number;
} | {
    line: number;
    target: 'palette';
    index: number;
    value: number;
} | {
    line: number;
    target: 'chrBank';
    slot: number;
    bank: number;
};
type LineRegsSource = {
    readonly mask: PpuMask;
    readonly control: PpuControl;
    readonly palette: Uint8Array;
    readonly chr: Uint8Array;
    readonly chrBanks: ChrBanks | null;
    readonly lineWrites: readonly PpuLineWrite[];
};
declare function checkLineWrites(writes: readonly PpuLineWrite[], height: number, banks?: ChrBanks | null): PpuLineWrite[];
declare class PpuLineCursor {
    readonly mask: PpuMask;
    readonly control: PpuControl;
    readonly palette: Uint8Array<ArrayBuffer>;
    chr: Uint8Array;
    private ownChr;
    private banks;
    private writes;
    private next;
    start(ppu: LineRegsSource): this;
    advance(line: number): boolean;
}
type LineWriteSupport = {
    check(writes: readonly PpuLineWrite[], height: number, banks: ChrBanks | null): PpuLineWrite[];
    cursor(): PpuLineCursor;
};
declare const NES_LINE_WRITES: LineWriteSupport;
export { PpuLineWrite, LineRegsSource, LineWriteSupport, NES_LINE_WRITES, checkLineWrites, PpuLineCursor, };
