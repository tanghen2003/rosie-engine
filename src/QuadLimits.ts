// What the quad-drawing hardware could not have shown, as optional rules on a finished
// frame. They only report: no pixel changes.
//
//   out.end();
//   const report = quadViolations(out, QUAD_LIMITS_STRICT);   // one QuadViolation per rule
//
// The rules about memory come from the hardware manuals. The budgets (commands and fill per
// frame) are magnitudes from the published figures of the era, not measurements: a game may
// set its own.
// Not here, because breaking them throws: texture sizes and the sprite memory (QuadVram), the
// number of commands (maxCommands), and planes that cannot be shown together (PlaneUnit).
import { PlaneUnit } from './PlaneUnit.js';
import { QuadNote, QuadProcessor, CORNER_MAX, CORNER_MIN } from './QuadProcessor.js';
import { ScrollOptions } from './PlaneScroll.js';
import { PlaneCells, PlaneMap } from './PlaneTypes.js';

type QuadLimits = {
  // Picture sizes the console could show, as [width, height].
  resolution?: { sizes: readonly (readonly [number, number])[] };
  // Commands per frame.
  commands?: { limit: number };
  // Pixels visited per frame; those of blend and shadow commands count `mixed` times.
  fill?: { limit: number; mixed?: number };
  // Corners from -1024 to 1023.
  coordinates?: true;
  // Gouraud, half and blend are only sure to work on colors, not on palette codes.
  codes?: true;
  // Bytes for the planes' maps and cells.
  planeMemory?: { limit: number };
  // Planes that need more reads of the memory than there is time for, wherever their data is
  // put. A frame that passes may still need its data placed with care.
  planeAccess?: true;
  // Planes made smaller: how many colors they may have, and which plane it hides.
  reduction?: true;
  // Rotation planes have maps and cells of their own.
  rotationData?: true;
};

type QuadRuleName = keyof QuadLimits;
// One broken rule: how much or how often, and for drawing the first place. The same shape as
// poly's PolyViolation.
type QuadViolation = { rule: QuadRuleName; count: number; message: string; x?: number; y?: number };
// A QuadConsole, or its two chips.
type QuadFrame = { sprites: QuadProcessor; planes: PlaneUnit };
type Broken = Omit<QuadViolation, 'rule'> | null;
type Plane = { map: PlaneMap; cells: PlaneCells };

const QUAD_SIZES = [320, 352].flatMap((w) => [224, 240, 256].map((h) => [w, h] as const));
// About 200,000 textured quads a second, at 60 frames a second.
const COMMANDS_PER_FRAME = 3300;
// About one pixel a clock (some 28.6 MHz), at 60 frames a second.
const PIXELS_PER_FRAME = 477000;
const MIXED_COST = 6;
// The planes' memory is four banks, each read eight times while eight pixels are shown.
const PLANE_MEMORY = 512 * 1024,
  BANKS = 4,
  READS = 8;

const QUAD_LIMITS_STRICT: QuadLimits = {
  resolution: { sizes: QUAD_SIZES },
  commands: { limit: COMMANDS_PER_FRAME },
  fill: { limit: PIXELS_PER_FRAME },
  coordinates: true,
  codes: true,
  planeMemory: { limit: PLANE_MEMORY },
  planeAccess: true,
  reduction: true,
  rotationData: true,
};
// Only the budgets.
const QUAD_LIMITS_LOOSE: QuadLimits = {
  commands: { limit: COMMANDS_PER_FRAME },
  fill: { limit: PIXELS_PER_FRAME },
};

// The rules the last finished frame breaks, in the order of QuadLimits' fields.
function quadViolations({ sprites, planes }: QuadFrame, L: QuadLimits): QuadViolation[] {
  const { work } = sprites,
    p = shownPlanes(planes);
  const checks: [QuadRuleName, Broken | undefined][] = [
    ['resolution', L.resolution && checkSize(planes, L.resolution.sizes)],
    ['commands', L.commands && over(sprites.commands, L.commands.limit, 'commands')],
    ['fill', L.fill && over(weighted(sprites, L.fill.mixed), L.fill.limit, 'pixels of fill')],
    [
      'coordinates',
      L.coordinates && noted(work.far, `with corners outside ${CORNER_MIN}..${CORNER_MAX}`),
    ],
    ['codes', L.codes && noted(work.codes, 'shading or mixing palette codes')],
    ['planeMemory', L.planeMemory && over(planeBytes(p), L.planeMemory.limit, 'bytes of planes')],
    ['planeAccess', L.planeAccess && checkAccess(p)],
    ['reduction', L.reduction && checkReduction(p)],
    ['rotationData', L.rotationData && checkRotationData(p)],
  ];
  return checks.flatMap(([rule, broken]) => (broken ? [{ rule, ...broken }] : []));
}

// Pixels with those of commands that read the picture back counted `mixed` times.
function weighted({ work }: QuadProcessor, mixed = MIXED_COST): number {
  return work.pixels + work.mixed * (mixed - 1);
}

function over(count: number, limit: number, what: string): Broken {
  return count > limit ? { count, message: `${count} ${what} (at most ${limit})` } : null;
}

function noted({ count, x, y }: QuadNote, what: string): Broken {
  return count ? { count, message: `${count} commands ${what}`, x, y } : null;
}

function checkSize(
  { width, height }: PlaneUnit,
  sizes: readonly (readonly [number, number])[],
): Broken {
  if (sizes.some(([w, h]) => w === width && h === height)) return null;
  return { count: 1, message: `picture ${width}x${height} is not a display mode` };
}

// The planes with a priority; the others are off.
type Shown = { scrolls: (ScrollOptions | null)[]; rotations: Plane[] };

function shownPlanes(planes: PlaneUnit): Shown {
  const on = <T extends { priority: number }>(o: T | null) => (o && o.priority > 0 ? o : null);
  return {
    scrolls: [0, 1, 2, 3].map((i) => on(planes.scroll(i))),
    rotations: [0, 1].flatMap((i) => on(planes.rotation(i)) ?? []),
  };
}

const mapBytes = (m: PlaneMap) => m.chars.length * 4;
// 4, 8 or 16 bits a pixel.
const cellBytes = ({ colors, pixels }: PlaneCells) =>
  (pixels.length * (colors === 16 ? 4 : colors === 256 ? 8 : 16)) / 8;

// Arrays used by several planes count once.
function planeBytes({ scrolls, rotations }: Shown): number {
  const sizes = new Map<unknown, number>();
  for (const o of [...scrolls, ...rotations])
    if (o) {
      sizes.set(o.map.chars, mapBytes(o.map));
      sizes.set(o.cells.pixels, cellBytes(o.cells));
    }
  return [...sizes.values()].reduce((a, b) => a + b, 0);
}

// How much smaller a plane may get across: 1, down to a half (2) or a quarter (4).
function reductionOf(o: ScrollOptions): 1 | 2 | 4 {
  const step = o.lineStepX ? Math.max(...Array.from(o.lineStepX)) : (o.stepX ?? 256);
  return step <= 256 ? 1 : step <= 512 ? 2 : 4;
}

// Reads while eight pixels are shown: the map, the cells, and the column table.
function readsOf(o: ScrollOptions): number {
  const cells = o.cells.colors === 16 ? 1 : o.cells.colors === 256 ? 2 : 4;
  return reductionOf(o) * (1 + cells) + (o.columnY ? 1 : 0);
}

// A rotation plane takes whole banks for its map and for its cells; the scroll planes share
// the reads of the rest.
function checkAccess({ scrolls, rotations }: Shown): Broken {
  const bank = PLANE_MEMORY / BANKS;
  const taken = rotations.reduce(
    (n, o) => n + Math.ceil(mapBytes(o.map) / bank) + Math.ceil(cellBytes(o.cells) / bank),
    0,
  );
  if (taken > BANKS)
    return { count: taken, message: `rotation planes need ${taken} of ${BANKS} memory banks` };
  const reads = scrolls.reduce((n, o) => n + (o ? readsOf(o) : 0), 0);
  return over(reads, (BANKS - taken) * READS, 'reads by scroll planes every eight pixels');
}

function checkReduction({ scrolls }: Shown): Broken {
  const problems = [0, 1].flatMap((i) => {
    const o = scrolls[i];
    if (!o) return [];
    const { colors } = o.cells,
      r = reductionOf(o),
      most = r === 4 ? 16 : 256;
    if (r > 1 && colors > most)
      return [`scroll plane ${i} at 1/${r} has ${colors} colors (at most ${most})`];
    const hides = r === 4 || (r === 2 && colors === 256);
    return hides && scrolls[i + 2] ? [`scroll plane ${i} at 1/${r} hides plane ${i + 2}`] : [];
  });
  return problems.length ? { count: problems.length, message: problems.join('; ') } : null;
}

function checkRotationData({ scrolls, rotations }: Shown): Broken {
  const users = new Map<unknown, number>();
  for (const o of [...scrolls, ...rotations])
    if (o) for (const a of [o.map.chars, o.cells.pixels]) users.set(a, (users.get(a) ?? 0) + 1);
  const shared = rotations.filter((o) => users.get(o.map.chars)! + users.get(o.cells.pixels)! > 2);
  if (!shared.length) return null;
  return { count: shared.length, message: 'a rotation plane shares its map or cells' };
}

export {
  QuadLimits,
  QuadRuleName,
  QuadViolation,
  QuadFrame,
  QUAD_LIMITS_STRICT,
  QUAD_LIMITS_LOOSE,
  QUAD_SIZES,
  quadViolations,
};
