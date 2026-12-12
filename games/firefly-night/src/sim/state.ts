// Game state: plain data only (numbers, booleans, three ObjectTables), so it can be hashed,
// snapshotted and restored. Rules live in the other sim modules.
import { CycleBudgetSnapshot, ObjectTable, defineObjectTable } from '@rosie-engine/core';
import { FLIES, MOTHS, PLAYER, ROUND, SCREEN, SUB } from '../content/tuning.js';

const enum Phase {
  Title = 0,
  Play = 1,
  Result = 2,
}

// How the sprites take turns when a scanline has more than 8: never (the same ones always
// drop out), alternate (the order reverses every other frame) or rotate (the first one
// moves on every frame).
const enum Flicker {
  Off = 0,
  Alternate = 1,
  Rotate = 2,
}

// The cartridge's nametable VRAM, as the PPU sees it. Vertical: two nametables side by
// side (64x30 tiles). Horizontal: two stacked (32x60). Four: four-screen, with 2 KB of VRAM
// on the cartridge (64x60).
const enum Vram {
  Vertical = 0,
  Horizontal = 1,
  Four = 2,
}

// The settings the page can change. They are part of the state (set by host commands in
// the input), so a replay shows the same picture. `vram`: how big the scroll plane is
// (see Vram). `lookUp`: the view pans up
// into the morning sky, as after a night, to show the vertical scroll at any time.
type Settings = {
  spriteLimit: boolean;
  flicker: Flicker;
  slowdown: boolean;
  vram: Vram;
  lookUp: boolean;
};
const COMMANDS: Record<string, Partial<Settings>> = {
  'limit-on': { spriteLimit: true },
  'limit-off': { spriteLimit: false },
  'flicker-off': { flicker: Flicker.Off },
  'flicker-alternate': { flicker: Flicker.Alternate },
  'flicker-rotate': { flicker: Flicker.Rotate },
  'slowdown-on': { slowdown: true },
  'slowdown-off': { slowdown: false },
  'vram-two': { vram: Vram.Vertical },
  'vram-horizontal': { vram: Vram.Horizontal },
  'vram-four': { vram: Vram.Four },
  'look-up': { lookUp: true },
  'look-down': { lookUp: false },
};

// What happened during a step; `present` turns these into sound.
type GameEvent =
  | { type: 'start'; round: number }
  | { type: 'jump' }
  | { type: 'catch'; x: number; y: number }
  | { type: 'swarm' }
  | { type: 'dawn' }
  | { type: 'hit'; lost: number }
  | { type: 'end'; caught: number };

// A firefly: position (sub), horizontal speed, the lane it drifts along, its bob angle and
// bob speed, and whether it is still settling onto its lane (out of a bush or after a
// swarm call or a moth hit).
const flySchema = {
  x: 'i32',
  y: 'i32',
  vx: 'i32',
  lane: 'u8',
  bob: 'u16',
  bobStep: 'u8',
  settling: 'u8',
  glow: 'u8',
} as const;
const sparkSchema = { x: 'i32', y: 'i32', t: 'u8' } as const;
const mothSchema = { x: 'i32', y: 'i32', vx: 'i32', lane: 'u8', bob: 'u16', life: 'u16' } as const;
type Flies = ObjectTable<typeof flySchema>;
type Sparks = ObjectTable<typeof sparkSchema>;
type Moths = ObjectTable<typeof mothSchema>;

type Player = {
  x: number; // left edge, sub
  y: number; // feet, sub
  vx: number;
  vy: number;
  onGround: boolean;
  jumpBuffer: number;
  facingLeft: boolean;
  walk: number; // frames spent walking, for the run animation
  safe: number; // frames left in which moths cannot hit
};

type State = {
  seed: number;
  rng: number; // xorshift32 state
  round: number;
  phase: Phase;
  frame: number; // video frames
  tick: number; // logic frames: video frames that were not lag frames
  timer: number; // frames left in the night, or the result screen's wait
  spawnTimer: number;
  swarmTimer: number;
  mothTimer: number;
  camX: number; // px: the world x shown at the left edge of the screen
  camY: number; // px: the world y shown at the top; 0 in the night, negative above it
  cpu: CycleBudgetSnapshot; // see cpu.ts
  cycles: number; // estimated cycles of the logic frame being run (or waited for)
  extraCycles: number; // one-off work added to the next logic frame
  lag: boolean; // this video frame was a lag frame
  lagFrames: number; // lag frames this night
  pendingPress: number; // buttons pressed during lag frames, for the next logic frame
  caught: number;
  best: number;
  settings: Settings;
  player: Player;
  flies: Flies;
  sparks: Sparks;
  moths: Moths;
};
type Snapshot = Omit<State, 'flies' | 'sparks' | 'moths'> & {
  flies: ReturnType<Flies['snapshot']>;
  sparks: ReturnType<Sparks['snapshot']>;
  moths: ReturnType<Moths['snapshot']>;
};

const PX = (n: number) => n * SUB;

// The next number from the state's generator, in 0 .. n - 1.
function rand(s: State, n: number): number {
  let x = s.rng;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  s.rng = x >>> 0;
  return s.rng % n;
}

function newPlayer(): Player {
  return {
    x: PX(PLAYER.startX),
    y: PX(SCREEN.groundY),
    vx: 0,
    vy: 0,
    onGround: true,
    jumpBuffer: 0,
    facingLeft: false,
    walk: 0,
    safe: 0,
  };
}

// Resets everything that belongs to one night; keeps seed, best, settings, phase and frame.
function setupRound(s: State, round: number) {
  s.round = round;
  s.rng = Math.imul(s.seed ^ 0x9e3779b9, round + 1) >>> 0 || 1;
  s.player = newPlayer();
  s.timer = ROUND.frames;
  s.spawnTimer = 0;
  s.swarmTimer = 0;
  s.mothTimer = 0;
  s.cpu = { remaining: null, fractionalPhase: 0, lags: 0 };
  s.cycles = 0;
  s.extraCycles = 0;
  s.lag = false;
  s.lagFrames = 0;
  s.pendingPress = 0;
  s.caught = 0;
  s.flies.clear();
  s.sparks.clear();
  s.moths.clear();
}

function createState(seed: number): State {
  const s = {
    seed: seed >>> 0,
    best: 0,
    frame: 0,
    tick: 0,
    phase: Phase.Title,
    camX: 0,
    camY: 0,
    settings: {
      spriteLimit: true,
      flicker: Flicker.Alternate,
      slowdown: true,
      vram: Vram.Vertical,
      lookUp: false,
    },
    flies: defineObjectTable(FLIES.capacity, flySchema),
    sparks: defineObjectTable(FLIES.sparkCapacity, sparkSchema),
    moths: defineObjectTable(MOTHS.capacity, mothSchema),
  } as State;
  setupRound(s, 1);
  return s;
}

// Applies the frame's host commands that change a setting; others are ignored.
function applyCommands(s: State, commands: readonly string[] | undefined) {
  for (const c of commands ?? []) if (COMMANDS[c]) s.settings = { ...s.settings, ...COMMANDS[c] };
}

function snapshotState(s: State): Snapshot {
  return {
    ...s,
    settings: { ...s.settings },
    cpu: { ...s.cpu },
    player: { ...s.player },
    flies: s.flies.snapshot(),
    sparks: s.sparks.snapshot(),
    moths: s.moths.snapshot(),
  };
}
function restoreState(d: Snapshot): State {
  const flies = defineObjectTable(FLIES.capacity, flySchema);
  const sparks = defineObjectTable(FLIES.sparkCapacity, sparkSchema);
  const moths = defineObjectTable(MOTHS.capacity, mothSchema);
  flies.restore(d.flies);
  sparks.restore(d.sparks);
  moths.restore(d.moths);
  return {
    ...d,
    settings: { ...d.settings },
    cpu: { ...d.cpu },
    player: { ...d.player },
    flies,
    sparks,
    moths,
  };
}

export {
  Phase,
  Flicker,
  Vram,
  Settings,
  COMMANDS,
  GameEvent,
  Flies,
  Moths,
  Player,
  State,
  Snapshot,
  PX,
  rand,
  setupRound,
  createState,
  applyCommands,
  snapshotState,
  restoreState,
};
