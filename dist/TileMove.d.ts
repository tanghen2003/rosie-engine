import { Rect2d } from './Box2d.js';
type TileTest = (tx: number, ty: number) => boolean;
type BoxHit = {
    x: -1 | 0 | 1;
    y: -1 | 0 | 1;
};
declare function boxTouchesTile(box: Readonly<Rect2d>, size: number, test: TileTest): boolean;
declare function moveBox(box: Rect2d, dx: number, dy: number, size: number, solid: TileTest, ledge?: TileTest): BoxHit;
export { TileTest, BoxHit, boxTouchesTile, moveBox };
