import { Mat3 } from './PolyMath.js';
import { Mesh, Object3D } from './Object3D.js';
import { CornerColor, Lights } from './PolyLighting.js';
import { ViewCorner } from './PolyClip.js';
import { Camera, Scene } from './Scene.js';
type ScreenPoint = {
    x: number;
    y: number;
    z: number;
};
type Divide = 'exact' | 'table';
type Viewport = {
    x: number;
    y: number;
    w: number;
    h: number;
};
type ProjectedFace = {
    mesh: Mesh;
    index: number;
    corners: ViewCorner[];
    colors: CornerColor[];
};
type ProjectedBox = {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
    z: number;
};
type BoxShape = {
    positionWorld: readonly number[];
    width: number;
    height: number;
    anchor: 'bottom' | 'center';
};
declare function cameraMatrix(camera: Camera): Mat3;
declare abstract class PolyProjector {
    divide: Divide;
    faces: number;
    drawn: number;
    backFaces: number;
    nearFaces: number;
    offPicture: number;
    private view;
    private readonly eye;
    private vp;
    private focal;
    protected near: number;
    protected abstract drawFace(face: ProjectedFace): boolean;
    protected get keepsNear(): boolean;
    protected isTextured({ mesh }: Pick<ProjectedFace, 'mesh' | 'index'>): boolean;
    protected checkDivide(): void;
    setCamera(camera: Camera, width: number, height: number, viewport?: Viewport): void;
    protected toView(x: number, y: number, z: number): number[];
    protected toScreen(vx: number, vy: number, vz: number): ScreenPoint;
    project(x: number, y: number, z: number): ScreenPoint;
    protected projectScene(scene: Scene): void;
    protected visit(node: Object3D, scene: Scene, L: Lights): void;
    private projectMesh;
    protected projectBillboard(b: BoxShape): ProjectedBox | null;
    private facesEye;
    protected onPicture(v: readonly ScreenPoint[]): boolean;
}
declare function corner(v: readonly number[], c: CornerColor, uv: readonly number[] | undefined, k: number): ViewCorner;
export { PolyProjector, ProjectedFace, ProjectedBox, BoxShape, Viewport, Divide, ScreenPoint, cameraMatrix, corner, };
