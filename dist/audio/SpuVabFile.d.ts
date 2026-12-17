import { AdpcmSample } from './BlockAdpcm.js';
import { SpuBank } from './SpuSong.js';
type VabContents = {
    bank: SpuBank;
    samples: {
        name: string;
        sample: AdpcmSample;
    }[];
};
type VabOptions = {
    name?: (sample: number) => string;
};
declare function readVab(vh: Uint8Array, vb?: Uint8Array, o?: VabOptions): VabContents;
export { readVab, VabContents, VabOptions };
