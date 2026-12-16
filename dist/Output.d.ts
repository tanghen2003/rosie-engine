interface RasterOutput {
    readonly width: number;
    readonly height: number;
    render(): Uint8ClampedArray;
    readonly pixelAspect?: number;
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
interface PcmSource {
    readonly sampleRate: number;
    seekMusic(track: string | null, frame: number): void;
    startSfx(id: string | null, framesLeft: number): void;
    setMutedChannels(mask: number): void;
    render(left: Int16Array, right: Int16Array, count: number): void;
}
export { RasterOutput, SnapshottableOutput, AudioSink, PcmSource };
