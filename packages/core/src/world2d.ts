// @rosie-engine/core/world2d: helpers for a 2D world in a game's `step`: overlapping boxes,
// moving a box through solid tiles, a platform game's falling body, grid maps and a following camera. All state is plain
// integer data, so it snapshots, hashes and replays like the rest of the game's state, and
// nothing here draws: the same helpers serve every console and renderer.
export { Rect2d, boxesOverlap } from './Box2d.js';
export * from './TileMove.js';
export * from './PlatformBody.js';
export * from './GridMap.js';
export * from './Camera2d.js';
export * from './CameraShake.js';
