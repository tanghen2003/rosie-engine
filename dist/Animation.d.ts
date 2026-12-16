import { Object3D } from './Object3D.js';
type TrackPath = `${'position' | 'rotation' | 'scale'}.${'x' | 'y' | 'z'}`;
type Track = {
    target: string;
    path: TrackPath;
    keys: readonly (readonly [number, number])[];
};
type ClipOptions = {
    loop?: boolean;
};
declare class AnimationClip {
    readonly name: string;
    readonly tracks: readonly Track[];
    readonly length: number;
    readonly loop: boolean;
    private readonly found;
    constructor(name: string, tracks: readonly Track[], o?: ClipOptions);
    valueAt(track: Track, frame: number): number;
    apply(root: Object3D, frame: number): void;
}
export { AnimationClip, Track, TrackPath, ClipOptions };
