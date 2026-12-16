import { PolyTexture } from '../PolyTypes.js';
import { GpuVram } from './GpuVram.js';
declare class GpuTextures {
    private readonly vram;
    private readonly places;
    private readonly drawn;
    sync: (x: number, y: number, w: number, h: number) => void;
    constructor(vram: GpuVram);
    texture(tex: PolyTexture): PolyTexture;
    private decoded;
    private readTexels;
}
export { GpuTextures };
