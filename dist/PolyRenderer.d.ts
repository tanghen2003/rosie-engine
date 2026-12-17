import { Framebuffer15 } from './Framebuffer15.js';
import { OrderingTable } from './OrderingTable.js';
import { PolyMode, PolyTexture, PolyVertex, SemiMode } from './PolyTypes.js';
import { Object3D } from './Object3D.js';
import { Lights } from './PolyLighting.js';
import { Camera, Scene } from './Scene.js';
import { Divide, PolyProjector, ProjectedFace, Viewport } from './PolyProjector.js';
type Tri = [
    mode: PolyMode,
    a: PolyVertex,
    b: PolyVertex,
    c: PolyVertex,
    tex?: PolyTexture,
    semi?: SemiMode
];
type Draw2d = (fb: Framebuffer15) => void;
type Prim = Tri | Draw2d;
type NearMode = 'drop' | 'clip' | 'subdivide';
type QuadSplit = 'fan' | 'hardware';
type RendererOptions = {
    buckets?: number;
    zShift?: number;
    near?: NearMode;
    subdivideSize?: number;
    subdivideLevels?: number;
    quadSplit?: QuadSplit;
    divide?: Divide;
};
type RenderOptions = {
    viewport?: Viewport;
};
declare class PolyRenderer extends PolyProjector {
    readonly ot: OrderingTable<Prim>;
    nearMode: NearMode;
    subdivideSize: number;
    subdivideLevels: number;
    quadSplit: QuadSplit;
    private readonly ground;
    private readonly queued;
    private meter;
    constructor(o?: RendererOptions);
    private checkOptions;
    drawAt(z: number, draw: Draw2d): void;
    clearQueue(): void;
    render(scene: Scene, camera: Camera, fb: Framebuffer15, o?: RenderOptions): void;
    protected get keepsNear(): boolean;
    protected drawFace(face: ProjectedFace): boolean;
    protected visit(node: Object3D, scene: Scene, L: Lights): void;
    private emit;
    private emitAll;
    private file;
    private addBillboard;
}
export { PolyRenderer, RendererOptions, RenderOptions, NearMode, QuadSplit };
