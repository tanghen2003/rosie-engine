import { Camera, Divide, Lights, Object3D, OrderingTable, PolyProjector, ProjectedFace, Scene, Viewport } from '@rosie-engine/poly';
import { QuadProcessor } from './QuadProcessor.js';
type QuadPrim = (chip: QuadProcessor) => void;
type QuadRendererOptions = {
    buckets?: number;
    zShift?: number;
    divide?: Divide;
};
type QuadRenderOptions = {
    viewport?: Viewport;
};
declare class QuadRenderer extends PolyProjector {
    readonly ot: OrderingTable<QuadPrim>;
    private readonly ground;
    private readonly queued;
    constructor(o?: QuadRendererOptions);
    drawAt(z: number, draw: QuadPrim): void;
    clearQueue(): void;
    render(scene: Scene, camera: Camera, chip: QuadProcessor, o?: QuadRenderOptions): void;
    protected isTextured({ mesh, index }: Pick<ProjectedFace, 'mesh' | 'index'>): boolean;
    protected visit(node: Object3D, scene: Scene, L: Lights): void;
    protected drawFace({ mesh, index, corners, colors }: ProjectedFace): boolean;
    private addSprite;
    private file;
}
export { QuadRenderer, QuadRendererOptions, QuadRenderOptions, QuadPrim };
