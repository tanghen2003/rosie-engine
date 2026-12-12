interface RasterOutput {
    readonly width: number;
    readonly height: number;
    render(): Uint8ClampedArray;
}
type SnapshottableOutput = {
    snapshot(): unknown;
    restore(data: unknown): void;
};
interface AudioSink {
    startMusic(track: string, offsetSeconds: number): void;
    stopMusic(): void;
    playSfx(id: string, remainingSeconds: number): void;
    stopSfx(): void;
    setMutedChannels(mask: number): void;
}
export { RasterOutput, SnapshottableOutput, AudioSink };
