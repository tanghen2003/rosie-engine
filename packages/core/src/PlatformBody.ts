// A body in a side-view platform game: gravity, walls, floors and one-way ledges on a map
// of square tiles. Positions and speeds are integers in fractions of a pixel (1 << subBits
// of them per pixel, 16 by default), so slow speeds add up; tiles stop the whole-pixel box.
//
//   const RULES = { w: 10, h: 14, tile: 8, gravity: 6, maxFall: 72, solid, ledge };
//   step:  if (jumpPressed && hero.onGround) hero.vy = -90;
//          if (downPressed) dropThrough(hero, RULES);
//          const hit = moveBody(hero, RULES);
//          if (hit.landed) events.push({ type: 'land' });
//
// Steering and the feel of the jump (buffering, late presses, short hops) are the game's:
// it sets vx and vy before the move.
import { Rect2d, checkInt } from './Box2d.js';
import { BoxHit, TileTest, moveBox } from './TileMove.js';

// Plain data for the game's state; (x, y) is the top-left corner.
type Body2d = { x: number; y: number; vx: number; vy: number; onGround: boolean };
type BodyRules = {
  // The body's size and the tile size, in pixels.
  w: number;
  h: number;
  tile: number;
  // Added to vy every frame, up to maxFall.
  gravity: number;
  maxFall: number;
  // Tiles that stop the body from every side, and ones it only lands on from above.
  solid: TileTest;
  ledge?: TileTest;
  // Fraction bits of positions and speeds, 0..8. Default 4: 1/16 pixel.
  subBits?: number;
};
// What the move hit (as moveBox), and whether the body came to the ground in it.
type BodyHit = BoxHit & { landed: boolean };

const LIMIT = 1 << 30;
const subBitsOf = (r: BodyRules) => checkInt(r.subBits ?? 4, 'subBits', 0, 8);

// The pixels the body covers, for boxesOverlap and boxTouchesTile.
function bodyBox(b: Readonly<Body2d>, r: BodyRules): Rect2d {
  const s = subBitsOf(r);
  checkInt(b.x, 'body x', -LIMIT, LIMIT);
  checkInt(b.y, 'body y', -LIMIT, LIMIT);
  return { x: b.x >> s, y: b.y >> s, w: r.w, h: r.h };
}

// Whether something one pixel below holds the box up.
const held = (box: Readonly<Rect2d>, r: BodyRules, ledge?: TileTest) =>
  moveBox({ ...box }, 0, 1, r.tile, r.solid, ledge).y > 0;

// One frame: gravity, then the move by (vx, vy), x first. A speed that ran into something
// becomes 0. Updates the body, onGround included.
function moveBody(b: Body2d, r: BodyRules): BodyHit {
  const s = subBitsOf(r),
    was = b.onGround,
    box = bodyBox(b, r);
  checkInt(b.vx, 'body vx', -LIMIT, LIMIT);
  checkInt(b.vy, 'body vy', -LIMIT, LIMIT);
  checkInt(r.gravity, 'gravity', 0, LIMIT);
  b.vy = Math.min(checkInt(r.maxFall, 'maxFall', 0, LIMIT), b.vy + r.gravity);
  const x = b.x + b.vx,
    y = b.y + b.vy;
  const hit = moveBox(box, (x >> s) - box.x, (y >> s) - box.y, r.tile, r.solid, r.ledge);
  b.x = hit.x ? box.x << s : x;
  b.y = hit.y ? box.y << s : y;
  if (hit.x) b.vx = 0;
  if (hit.y) b.vy = 0;
  // At rest, gravity moves the body less than a pixel in most frames, so look below too.
  b.onGround = hit.y > 0 || (b.vy >= 0 && held(box, r, r.ledge));
  return { ...hit, landed: b.onGround && !was };
}

// Lets a body that stands on a ledge fall through it, by moving it one pixel down. Returns
// false, and changes nothing, if it is in the air or also stands on something solid.
function dropThrough(b: Body2d, r: BodyRules): boolean {
  if (!b.onGround || !r.ledge || held(bodyBox(b, r), r)) return false;
  b.y += 1 << subBitsOf(r);
  b.onGround = false;
  return true;
}

export { Body2d, BodyRules, BodyHit, bodyBox, moveBody, dropThrough };
