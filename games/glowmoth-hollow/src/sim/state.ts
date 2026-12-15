// Game state: plain integers, booleans and arrays, so it snapshots as JSON. Positions are
// in 1/16 pixel (SUB) for the moth and the beetles; everything else is in pixels or tiles.
import { Camera2d, camera2d } from '@rosie-engine/core/world2d';
import { LEVEL } from '../content/level.js';
import { TILE } from './world.js';

const SUB = 16;
const HERO_W = 10,
  HERO_H = 14;
const BEETLE_W = 14,
  BEETLE_H = 8;
const SCREEN_W = 256,
  SCREEN_H = 240;

type Scene = 'title' | 'play' | 'clear';
type Hero = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  onGround: boolean;
  coyote: number; // frames left to jump after leaving the ground
  buffer: number; // frames left of a jump pressed early
  rising: boolean; // a jump in progress whose button is still held
  dead: number; // frames left of the death pause (0: alive)
  anim: number;
};
type Beetle = { x: number; y: number; dir: 1 | -1; alive: boolean; squash: number };
type State = {
  scene: Scene;
  t: number; // frames since the scene began
  time: number; // frames of play
  hero: Hero;
  camera: Camera2d;
  beetles: Beetle[];
  seeds: boolean[]; // taken
  taken: number;
  checkpoint: number; // index into LEVEL.checkpoints, -1 for the start
  deaths: number;
  best: number; // fastest clear so far (frames), 0 for none
  prev: number; // buttons held last frame, for presses
};
type GameEvent =
  | { type: 'start' }
  | { type: 'jump' }
  | { type: 'seed'; index: number }
  | { type: 'stomp' }
  | { type: 'die' }
  | { type: 'checkpoint'; index: number }
  | { type: 'clear'; time: number }
  | { type: 'title' };

// Where the moth stands at a checkpoint (-1: the start).
function spawnPoint(checkpoint: number): [number, number] {
  const [col, row] =
    checkpoint < 0
      ? LEVEL.start
      : [LEVEL.checkpoints[checkpoint]!, groundRow(LEVEL.checkpoints[checkpoint]!)];
  return [col! * TILE * SUB, (row! * TILE - HERO_H) * SUB];
}
function groundRow(col: number): number {
  for (const [x0, x1, top] of LEVEL.ground) if (col >= x0! && col <= x1!) return top!;
  throw new RangeError(`no ground at column ${col}`);
}

function newHero(checkpoint: number): Hero {
  const [x, y] = spawnPoint(checkpoint);
  return {
    x,
    y,
    vx: 0,
    vy: 0,
    facing: 1,
    onGround: false,
    coyote: 0,
    buffer: 0,
    rising: false,
    dead: 0,
    anim: 0,
  };
}

function newRun(best: number): State {
  const hero = newHero(-1);
  const camera = camera2d(SCREEN_W, SCREEN_H);
  return {
    scene: 'play',
    t: 0,
    time: 0,
    hero,
    camera,
    beetles: LEVEL.beetles.map(([col, row]) => ({
      x: col! * TILE * SUB,
      y: (row! * TILE - BEETLE_H) * SUB,
      dir: -1,
      alive: true,
      squash: 0,
    })),
    seeds: LEVEL.seeds.map(() => false),
    taken: 0,
    checkpoint: -1,
    deaths: 0,
    best,
    prev: 0,
  };
}

function createState(): State {
  return { ...newRun(0), scene: 'title' };
}

type Snapshot = State;
const snapshotState = (s: State): Snapshot => JSON.parse(JSON.stringify(s)) as Snapshot;
const restoreState = (d: Snapshot): State => JSON.parse(JSON.stringify(d)) as State;

export {
  SUB,
  HERO_W,
  HERO_H,
  BEETLE_W,
  BEETLE_H,
  SCREEN_W,
  SCREEN_H,
  Scene,
  Hero,
  Beetle,
  State,
  GameEvent,
  Snapshot,
  spawnPoint,
  groundRow,
  newHero,
  newRun,
  createState,
  snapshotState,
  restoreState,
};
