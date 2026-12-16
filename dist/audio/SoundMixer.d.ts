import { QuadSound, SoundState } from './QuadSound.js';
declare class SoundMixer {
    readonly sound: QuadSound;
    private readonly out;
    private readonly left;
    private readonly right;
    private readonly send;
    private before;
    private after;
    private reverb;
    private last;
    private lastMuted;
    constructor(sound: QuadSound);
    mix(state?: SoundState, muted?: number): Int16Array;
    private carry;
    private addNote;
    private partsOf;
}
export { SoundMixer };
