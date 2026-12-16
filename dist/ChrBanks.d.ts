type ChrBankSize = 1024 | 2048 | 4096 | 8192;
type ChrRomOptions = {
    rom: Uint8Array;
    bankSize: ChrBankSize;
};
type ChrBanksSnapshot = {
    banks: number[];
    romHash: string;
};
declare const CHR_ROM_MAX: number;
declare class ChrBanks {
    readonly rom: Uint8Array;
    readonly bankSize: ChrBankSize;
    readonly banks: Uint16Array;
    readonly romHash: string;
    private attached;
    constructor(o: ChrRomOptions);
    attach(window: Uint8Array): void;
    get bankCount(): number;
    check(slot: number, bank: number): void;
    copy(slot: number, bank: number, window: Uint8Array): void;
    map(slot: number, bank: number, window: Uint8Array): void;
    fill(window: Uint8Array): void;
    snapshot(): ChrBanksSnapshot;
    checkSnapshot(s: ChrBanksSnapshot): void;
    restore(s: ChrBanksSnapshot, window: Uint8Array): void;
}
export { ChrBankSize, ChrRomOptions, ChrBanksSnapshot, CHR_ROM_MAX, ChrBanks };
