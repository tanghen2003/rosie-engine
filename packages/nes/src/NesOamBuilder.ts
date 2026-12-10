// Builds an OAM entry list from slot-indexed sprite objects.
//
// - Objects are visited by slot. With `reverse`, slots are visited from last to
//   first; alternating this each frame is the usual way to rotate which objects
//   lose sprites when the 64-entry limit is reached (flicker).
// - Each object places its parts relative to (x, y). A horizontally flipped
//   object mirrors part offsets around its origin and toggles the flip bit.
// - Parts whose x falls outside 0..255 are skipped; y wraps to 8 bits.
// - `behind` sets the background-priority bit.
// - Overlay entries (HUD and similar) are added before the objects when
//   `reverse` is set, after them otherwise. Every entry counts toward the limit.
import { GraphicPart } from './GraphicsPrimitives.js';
import { NesOamEntry } from './OamMemory.js';
import { visitSlotRange } from '@rosie-engine/core';

const OAM_CAPACITY = 64;
/** @deprecated Legacy, kept for existing games; use SPRITE_FLIP_X. */
const OAM_FLIP_X = 64;
/** @deprecated Legacy, kept for existing games; use SPRITE_FLIP_Y. */
const OAM_FLIP_Y = 128;
/** @deprecated Legacy, kept for existing games; use SPRITE_BEHIND. */
const OAM_BEHIND_BACKGROUND = 32;

/** @deprecated Legacy, kept for existing games; use SpriteList.addMeta parts. */
type OamObject = {
  slot: number;
  x: number;
  y: number;
  flip: boolean;
  parts: readonly GraphicPart[];
  behind?: boolean;
  // Called once when the object is drawn; returns the parts to draw this frame.
  visit?: () => readonly GraphicPart[];
};

type OamBuildOptions = { slots: number; reverse: boolean; capacity?: number };

/** @deprecated Legacy, kept for existing games; use SpriteList (add / addMeta, 64-sprite limit and dropped count). */
function buildOam(
  objects: readonly OamObject[],
  overlay: readonly NesOamEntry[],
  options: OamBuildOptions,
): NesOamEntry[] {
  const capacity = options.capacity ?? OAM_CAPACITY;
  const result: NesOamEntry[] = [];
  const add = (e: NesOamEntry) => {
    if (result.length < capacity) result.push(e);
  };
  if (options.reverse) overlay.forEach(add);
  const bySlot: (OamObject | undefined)[] = Array(options.slots);
  for (const o of objects) {
    if (!Number.isInteger(o.slot) || o.slot < 0 || o.slot >= options.slots)
      throw new RangeError('invalid OAM slot');
    if (bySlot[o.slot]) throw new Error('duplicate OAM slot');
    bySlot[o.slot] = o;
  }
  const last = options.slots - 1;
  visitSlotRange(options.slots, options.reverse ? last : 0, options.reverse ? 0 : last, (slot) => {
    if (result.length >= capacity) return false;
    const o = bySlot[slot];
    if (!o) return true;
    for (const p of o.visit ? o.visit() : o.parts) {
      if (result.length >= capacity) break;
      const sx = o.x + (o.flip ? -p.dx - 8 : p.dx);
      if (sx < 0 || sx > 255) continue;
      add({
        x: sx,
        y: (o.y + p.dy) & 255,
        tile: p.tile,
        attr: (p.attr ^ (o.flip ? OAM_FLIP_X : 0)) | (o.behind ? OAM_BEHIND_BACKGROUND : 0),
        slot: o.slot,
      });
    }
    return true;
  });
  if (!options.reverse) overlay.forEach(add);
  return result;
}

export {
  OAM_CAPACITY,
  OAM_FLIP_X,
  OAM_FLIP_Y,
  OAM_BEHIND_BACKGROUND,
  OamObject,
  OamBuildOptions,
  buildOam,
};
