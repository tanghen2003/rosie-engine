// @ts-check
// The gallery floor plan, one character per cell (64 world units): nine bays side by side,
// west to east, each six cells wide inside. The walls between bays have a doorway two
// cells wide near the south side. No imports: this is data.
//   #  wall (solid)    .  floor

const BAYS = 9;
const COLS = BAYS * 7 + 1;
const ROWS = 10;
const DOOR_ROWS = [6, 7];

/** @param {number} row @param {number} col */
function cellChar(row, col) {
  if (row === 0 || row === ROWS - 1 || col === 0 || col === COLS - 1) return '#';
  if (col % 7 === 0 && !DOOR_ROWS.includes(row)) return '#';
  return '.';
}

const MAP = Array.from({ length: ROWS }, (_, row) =>
  Array.from({ length: COLS }, (_, col) => cellChar(row, col)).join(''),
);

/** @typedef {{ solid?: boolean }} TileKind */
/** @type {Record<string, TileKind>} */
const TILES = {
  '#': { solid: true },
  '.': {},
};

export { MAP, TILES };
