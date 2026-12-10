// Game state: plain data only (numbers, booleans, one ObjectTable), so it can be hashed,
// snapshotted and restored. Rules live in the other sim modules.
import { ObjectTable, defineObjectTable } from '@rosie-engine/core';
import { CAMERA, OBJECTS, PLAYER, SUB } from '../content/tuning.js';
import { mix } from './tower.js';

const enum Phase {
  Title = 0,
  Play = 1,
  Fallen = 2,
}
const enum Kind {
  Ember = 1,
  Wisp = 2,
  Spark = 3,
}

// What happened during a step; `present` turns these into sound.
type GameEvent =
  | { type: 'start'; run: number }
  | { type: 'jump' }
  | { type: 'ember'; x: number; y: number }
  | { type: 'stomp'; x: number; y: number }
  | { type: 'fall'; score: number };

const objectSchema = { kind: 'u8', x: 'i32', y: 'i32', vx: 'i32', t: 'u16', base: 'i32' } as const;
type Objects = ObjectTable<typeof objectSchema>;

// The climber. A singleton with its own fields, so it is a record rather than a table slot.
type Player = {
  x: number; // left edge, sub
  y: number; // feet, sub
  vx: number;
  vy: number;
  onGround: boolean;
  coyote: number;
  jumpBuffer: number;
  facingLeft: boolean;
  walk: number; // frames spent walking, for the run animation
};

type State = {
  seed: number;
  run: number;
  levelSeed: number;
  phase: Phase;
  frame: number;
  timer: number;
  player: Player;
  camY: number; // world y (sub) shown on the first playfield scanline
  scrolling: boolean;
  spawnedTo: number; // highest platform row whose objects were spawned
  height: number; // best height this run, in tiles
  bonus: number;
  best: number;
  objects: Objects;
};
type Snapshot = Omit<State, 'objects'> & { objects: ReturnType<Objects['snapshot']> };

const PX = (n: number) => n * SUB;
const score = (s: State) => s.height + s.bonus;

function newPlayer(): Player {
  return {
    x: PX(PLAYER.startX),
    y: 0,
    vx: 0,
    vy: 0,
    onGround: true,
    coyote: 0,
    jumpBuffer: 0,
    facingLeft: false,
    walk: 0,
  };
}

// Resets everything that belongs to one climb; keeps seed, best, phase and frame.
function setupRun(s: State, run: number) {
  s.run = run;
  s.levelSeed = mix(s.seed, run);
  s.player = newPlayer();
  s.camY = PX(CAMERA.startOffset);
  s.scrolling = false;
  s.spawnedTo = 0;
  s.height = 0;
  s.bonus = 0;
  s.timer = 0;
  s.objects.clear();
}

function createState(seed: number): State {
  const s = {
    seed: seed >>> 0,
    best: 0,
    frame: 0,
    phase: Phase.Title,
    objects: defineObjectTable(OBJECTS.capacity, objectSchema),
  } as State;
  setupRun(s, 1);
  return s;
}

function snapshotState(s: State): Snapshot {
  return { ...s, player: { ...s.player }, objects: s.objects.snapshot() };
}
function restoreState(d: Snapshot): State {
  const objects = defineObjectTable(OBJECTS.capacity, objectSchema);
  objects.restore(d.objects);
  return { ...d, player: { ...d.player }, objects };
}

export {
  Phase,
  Kind,
  GameEvent,
  Objects,
  Player,
  State,
  Snapshot,
  PX,
  score,
  setupRun,
  createState,
  snapshotState,
  restoreState,
};
