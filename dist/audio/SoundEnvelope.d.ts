type SoundEnvelope = {
    attack?: number;
    decay?: number;
    level?: number;
    fade?: number;
    release?: number;
};
declare const SILENT = 1023;
declare function checkEnvelope(where: string, e: SoundEnvelope): Required<SoundEnvelope>;
declare function attenuation(e: Required<SoundEnvelope>, t: number, off: number | null): number;
declare function silentFrom(e: Required<SoundEnvelope>, off: number | null): number;
export { SoundEnvelope, SILENT, attenuation, checkEnvelope, silentFrom };
