// The jar's light on the sky: which 16x16 attribute blocks it reaches and how bright it is.
// Brightness is a palette swap of background palette 3; reach is how many blocks use that
// palette. world.ts draws the lit blocks with the glow tiles.
import { GLOW } from '../content/art.js';
import { PLAYER, SUB } from '../content/tuning.js';
import { Phase, State } from '../sim/state.js';

const BLOCK = 16; // px: one attribute area
const GLOW_PALETTE = 3;

// The glow this frame: the child's block (world block coordinates), its level in GLOW (or
// null for none: nothing caught, or the child is not out yet).
type Glow = { bx: number; by: number; level: (typeof GLOW)[number] } | null;

// The view's top (camY) above which the sun (world rows -16 to -13) can be on screen. The
// sun and the jar's light share palette 3, so the light goes out while the sun shows.
const SUN_SHOWS = -96;

function glowOf(s: State): Glow {
  if (s.phase !== Phase.Play) return null; // the jar is put away on the title and result screens
  if (s.camY < SUN_SHOWS) return null; // the sun is on screen, with palette 3
  let level = null;
  for (const g of GLOW) if (s.caught >= g.from) level = g;
  if (!level) return null;
  const x = Math.floor(s.player.x / SUB) + PLAYER.size / 2,
    y = Math.floor(s.player.y / SUB) - PLAYER.size / 2;
  return { bx: Math.floor(x / BLOCK), by: Math.floor(y / BLOCK), level };
}

// 0: unlit, 1: dim, 2: bright, for the block at world block (bx, by).
function glowRing(g: Glow, bx: number, by: number): number {
  if (!g) return 0;
  const d = Math.max(Math.abs(bx - g.bx), Math.abs(by - g.by));
  return d <= g.level.bright ? 2 : d <= g.level.dim ? 1 : 0;
}

export { BLOCK, GLOW_PALETTE, Glow, glowOf, glowRing };
