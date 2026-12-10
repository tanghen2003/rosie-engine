// Embers, wisps and sparks: slots in an ObjectTable, behaviour looked up by kind.
import { OBJECTS, PLAYER, SCORE, SCREEN, SUB } from '../content/tuning.js';
import { Ledge, PLATFORM_GAP, TILE, Tower, mix } from './tower.js';
import { X_MAX, X_MIN } from './player.js';
import { GameEvent, Kind, Phase, PX, State } from './state.js';

// Passed to every behaviour for one frame.
type ObjectContext = {
  s: State;
  events: GameEvent[];
  prevFeet: number; // the climber's feet before this frame's move (sub)
  fall: () => void; // ends the run
};
type Behavior = {
  // Per-frame update. Return false to skip the despawn and contact checks this frame.
  tick?(ctx: ObjectContext, slot: number): boolean;
  // The climber overlaps this object during play.
  touch?(ctx: ObjectContext, slot: number): void;
};

const tri = (t: number, half: number) => {
  const m = t % (half * 2);
  return m < half ? m : half * 2 - m;
};

function spark(s: State, x: number, y: number) {
  s.objects.spawn(0, OBJECTS.capacity - 1, { kind: Kind.Spark, x, y, t: OBJECTS.sparkFrames });
}

function collect(ctx: ObjectContext, slot: number, type: 'ember' | 'stomp', points: number) {
  const { s } = ctx,
    o = s.objects.fields;
  const x = o.x[slot]!,
    y = o.y[slot]!;
  s.bonus += points;
  ctx.events.push({ type, x, y });
  spark(s, x, y);
  s.objects.despawn(slot);
}

const behaviors: Record<Kind, Behavior> = {
  [Kind.Ember]: {
    touch: (ctx, i) => collect(ctx, i, 'ember', SCORE.ember),
  },
  [Kind.Wisp]: {
    tick({ s }, i) {
      const o = s.objects.fields;
      o.t[i]!++;
      let x = o.x[i]! + o.vx[i]!;
      if (x < X_MIN || x > X_MAX) {
        o.vx[i] = -o.vx[i]!;
        x = Math.max(X_MIN, Math.min(X_MAX, x));
      }
      o.x[i] = x;
      o.y[i] = o.base[i]! - PX(tri(o.t[i]! >> 2, OBJECTS.wispBobHalf));
      return true;
    },
    touch(ctx, i) {
      const { s } = ctx;
      // Landing on top stomps it; any other contact ends the run.
      if (s.player.vy > 0 && ctx.prevFeet <= s.objects.fields.y[i]! + PX(OBJECTS.stompWindow)) {
        s.player.vy = -PLAYER.stompBounce;
        collect(ctx, i, 'stomp', SCORE.stomp);
      } else ctx.fall();
    },
  },
  [Kind.Spark]: {
    tick({ s }, i) {
      if (--s.objects.fields.t[i]! === 0) s.objects.despawn(i);
      return false;
    },
  },
};

// Spawns the embers and wisps that belong to platform row p.
function spawnRow(tower: Tower, s: State, p: number) {
  const row = tower.platformRow(s.levelSeed, p);
  const top = -p * PLATFORM_GAP;
  const last = OBJECTS.capacity - 1;
  const h = mix(s.levelSeed, p * 13 + 5);
  if (h % OBJECTS.emberEvery === 0) {
    const cols: number[] = [];
    row.forEach((t, c) => t !== Ledge.Empty && cols.push(c));
    const col = cols[(h >>> 4) % cols.length]!;
    s.objects.spawn(0, last, {
      kind: Kind.Ember,
      x: PX(col * TILE),
      y: PX(top - OBJECTS.emberLift),
    });
  }
  const w = mix(s.levelSeed, p * 17 + 9);
  if (p >= OBJECTS.wispFromRow && w % 100 < OBJECTS.wispChance(p)) {
    const speed = OBJECTS.wispSpeed(p);
    const y = PX(top - OBJECTS.wispLift);
    s.objects.spawn(0, last, {
      kind: Kind.Wisp,
      x: X_MIN + ((w >>> 8) % (X_MAX - X_MIN)),
      base: y,
      y,
      vx: (w >>> 20) & 1 ? speed : -speed,
      t: (w >>> 12) & 0xff,
    });
  }
}

// Spawns rows as they come within spawnAheadPx of the top of the view.
function spawnAhead(tower: Tower, s: State) {
  const viewTop = Math.floor(s.camY / SUB);
  while (-(s.spawnedTo + 1) * PLATFORM_GAP >= viewTop - OBJECTS.spawnAheadPx)
    spawnRow(tower, s, ++s.spawnedTo);
}

const overlaps = (
  ax: number,
  ay: number,
  aw: number,
  ah: number,
  bx: number,
  by: number,
  bw: number,
  bh: number,
) => ax < bx + bw && bx < ax + aw && ay < by + bh && by < ay + ah;

// Updates every object, drops those below the view, and resolves contact with the climber.
// Contact is checked only if the run was live when the frame's object pass began.
function updateObjects(ctx: ObjectContext) {
  const { s } = ctx,
    o = s.objects.fields,
    p = s.player;
  const bottom = s.camY + PX(SCREEN.viewHeight + OBJECTS.despawnBelowPx);
  const live = s.phase === Phase.Play;
  const size = PX(OBJECTS.size);
  s.objects.forEachActive(0, OBJECTS.capacity - 1, (i) => {
    const b = behaviors[o.kind[i] as Kind];
    if (b.tick && !b.tick(ctx, i)) return;
    if (o.y[i]! > bottom) {
      s.objects.despawn(i);
      return;
    }
    if (
      live &&
      b.touch &&
      overlaps(
        p.x + PX(1),
        p.y - PX(PLAYER.height),
        PX(6),
        PX(PLAYER.height),
        o.x[i]!,
        o.y[i]!,
        size,
        size,
      )
    )
      b.touch(ctx, i);
  });
}

export { ObjectContext, Behavior, behaviors, spawnRow, spawnAhead, updateObjects, tri };
