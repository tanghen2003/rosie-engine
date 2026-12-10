// The climber and the objects as OAM entries (8x8 sprites, pattern table 1).
import { MetaspritePart, NesOamEntry, SpriteList, VirtualPpu } from '@rosie-engine/nes';
import { SPR } from '../content/art.js';
import { OBJECTS, SCREEN, SUB } from '../content/tuning.js';
import { Kind, Phase, State } from '../sim/state.js';

// The climber: two tiles around an anchor at the centre of its body (4 pixels in, 8 above
// the feet), so flipping it mirrors it in place and upside down swaps the halves.
const climberParts = (frame: number): MetaspritePart[] => [
  { dx: -4, dy: -8, tile: frame },
  { dx: -4, dy: 0, tile: frame + 1 },
];

function climberFrame(s: State): number {
  const p = s.player;
  if (!p.onGround) return SPR.jump;
  if (p.walk) return (p.walk >> 3) & 1 ? SPR.run1 : SPR.run2;
  return SPR.idle;
}

function spriteEntries(s: State, camPx: number): NesOamEntry[] {
  // Sprites above the playfield (over the HUD) are not drawn.
  const sprites = new SpriteList({ visible: { top: SCREEN.viewTop, bottom: 239 } });
  const screenY = (y: number) => y - camPx + SCREEN.viewTop; // world → screen
  const px = Math.floor(s.player.x / SUB),
    feet = Math.floor(s.player.y / SUB);
  const fallen = s.phase === Phase.Fallen;
  const parts = climberParts(climberFrame(s));
  if (fallen) parts.reverse(); // top half first
  sprites.addMeta(px + 4, screenY(feet - 8), parts, {
    flipX: s.player.facingLeft,
    flipY: fallen,
  });
  const o = s.objects.fields;
  s.objects.forEachActive(0, OBJECTS.capacity - 1, (i) => {
    const x = Math.floor(o.x[i]! / SUB),
      y = screenY(Math.floor(o.y[i]! / SUB));
    switch (o.kind[i] as Kind) {
      case Kind.Ember:
        sprites.add(x, y, SPR.ember + ((s.frame >> 3) & 1), { palette: 1 });
        break;
      case Kind.Wisp:
        sprites.add(x, y, SPR.wisp + ((o.t[i]! >> 3) & 1), {
          palette: 2,
          flipX: o.vx[i]! < 0,
        });
        break;
      case Kind.Spark:
        sprites.add(x, y - (OBJECTS.sparkFrames - o.t[i]!), SPR.spark, { palette: 1 });
        break;
    }
  });
  return [...sprites.entries];
}

function drawSprites(ppu: VirtualPpu, s: State, camPx: number) {
  ppu.setOamEntries(spriteEntries(s, camPx));
}

export { climberFrame, spriteEntries, drawSprites };
