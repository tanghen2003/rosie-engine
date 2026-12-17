import { Rect2d } from './Box2d.js';
import { BoxHit, TileTest } from './TileMove.js';
type Body2d = {
    x: number;
    y: number;
    vx: number;
    vy: number;
    onGround: boolean;
};
type BodyRules = {
    w: number;
    h: number;
    tile: number;
    gravity: number;
    maxFall: number;
    solid: TileTest;
    ledge?: TileTest;
    subBits?: number;
};
type BodyHit = BoxHit & {
    landed: boolean;
};
declare function bodyBox(b: Readonly<Body2d>, r: BodyRules): Rect2d;
declare function moveBody(b: Body2d, r: BodyRules): BodyHit;
declare function dropThrough(b: Body2d, r: BodyRules): boolean;
export { Body2d, BodyRules, BodyHit, bodyBox, moveBody, dropThrough };
