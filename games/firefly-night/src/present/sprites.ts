// The child, the moths, the sparks and the fireflies as OAM entries (8x8 sprites, pattern
// table 1), in screen coordinates.
//
// OAM order decides who drops out on a scanline with more than 8 sprites: the first 8 in
// OAM order are drawn. The child always goes first. The other objects take turns as the
// flicker setting says: never (the same ones always drop out), alternate (their order
// reverses every other frame, so two groups take turns) or rotate (the first one moves on
// every frame, spreading the gaps more evenly).
import { MetaspritePart, NesOamEntry, SpriteList, VirtualPpu } from '@rosie-engine/nes';
import { SPR } from '../content/art.js';
import { FLIES, MOTHS, PLAYER, SCREEN, SUB } from '../content/tuning.js';
import { Flicker, Phase, State } from '../sim/state.js';

// One object's sprites: screen position of the anchor, parts and look.
type Drawn = { x: number; y: number; parts: MetaspritePart[]; palette: number; flipX: boolean };

const childParts = (first: number): MetaspritePart[] => [
  { dx: -8, dy: -16, tile: first },
  { dx: 0, dy: -16, tile: first + 1 },
  { dx: -8, dy: -8, tile: first + 2 },
  { dx: 0, dy: -8, tile: first + 3 },
];
const one = (tile: number): MetaspritePart[] => [{ dx: 0, dy: 0, tile }];
const pair = (tile: number): MetaspritePart[] => [
  { dx: 0, dy: 0, tile },
  { dx: 8, dy: 0, tile: tile + 1 },
];

function childFrame(s: State): number {
  const p = s.player;
  if (!p.onGround) return SPR.jump;
  if (p.walk) return (p.walk >> 3) & 1 ? SPR.run1 : SPR.run2;
  return SPR.idle;
}

// The child, unless on the title screen or blinking after a moth hit. Its anchor is the
// middle of its feet.
function child(s: State): Drawn | null {
  if (s.phase === Phase.Title || (s.player.safe >> 2) & 1) return null;
  const x = Math.floor(s.player.x / SUB) + PLAYER.size / 2 - s.camX,
    y = Math.floor(s.player.y / SUB) - s.camY;
  if (y - PLAYER.size >= SCREEN.height) return null;
  return { x, y, parts: childParts(childFrame(s)), palette: 0, flipX: s.player.facingLeft };
}

// Every other object in view, in table order: moths, sparks, fireflies.
function objects(s: State): Drawn[] {
  const out: Drawn[] = [];
  const at = (x: number, y: number, width: number, d: Omit<Drawn, 'x' | 'y'>) => {
    const sx = Math.floor(x / SUB) - s.camX,
      sy = Math.floor(y / SUB) - s.camY;
    if (sx >= 0 && sx <= SCREEN.width - width && sy < SCREEN.height)
      out.push({ x: sx, y: sy, ...d });
  };
  const m = s.moths.fields;
  s.moths.forEachActive(0, MOTHS.capacity - 1, (i) => {
    const tile = SPR.moth + ((m.bob[i]! >> 9) & 1) * 2;
    at(m.x[i]!, m.y[i]!, MOTHS.width, { parts: pair(tile), palette: 2, flipX: m.vx[i]! < 0 });
  });
  const k = s.sparks.fields;
  s.sparks.forEachActive(0, FLIES.sparkCapacity - 1, (i) => {
    at(k.x[i]!, k.y[i]!, 8, { parts: one(SPR.spark), palette: 1, flipX: false });
  });
  const f = s.flies.fields;
  s.flies.forEachActive(0, FLIES.capacity - 1, (i) => {
    const tile = f.glow[i]! < FLIES.glowFrames / 2 ? SPR.fly : SPR.fly + 1;
    at(f.x[i]!, f.y[i]!, FLIES.size, { parts: one(tile), palette: 1, flipX: false });
  });
  return out;
}

// The objects in this frame's OAM order. It follows logic frames (`tick`), so a lag frame
// shows the same sprites as the frame before: the picture holds.
function flickerOrder(s: State, list: Drawn[]): Drawn[] {
  if (s.settings.flicker === Flicker.Alternate && s.tick & 1) return list.reverse();
  if (s.settings.flicker === Flicker.Rotate && list.length) {
    const start = (s.tick * 7) % list.length;
    return [...list.slice(start), ...list.slice(0, start)];
  }
  return list;
}

// The frame's sprites; `dropped` counts those refused because OAM's 64 were used.
function buildSprites(s: State): { entries: NesOamEntry[]; wanted: number; dropped: number } {
  const sprites = new SpriteList({ visible: { top: SCREEN.hudLines, bottom: 239 } });
  const c = child(s);
  const list = [...(c ? [c] : []), ...flickerOrder(s, objects(s))];
  let wanted = 0;
  for (const d of list) {
    wanted += d.parts.length;
    sprites.addMeta(d.x, d.y, d.parts, { palette: d.palette, flipX: d.flipX });
  }
  return { entries: [...sprites.entries], wanted, dropped: sprites.dropped };
}

function drawSprites(ppu: VirtualPpu, s: State) {
  ppu.setOamEntries(buildSprites(s).entries);
}

export { childFrame, buildSprites, drawSprites };
