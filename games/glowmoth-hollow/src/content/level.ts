// The hollow, in tiles (8x8 pixels): 208 columns by 30 rows. Rows 0 and 1 are the ceiling.
// Ground runs from its top row to the bottom of the map; a gap is where no ground is.
const LEVEL = {
  width: 208,
  height: 30,
  // [first column, last column, top row]: moss on the top row, rock below.
  ground: [
    [0, 30, 26],
    [35, 60, 26],
    [61, 80, 23],
    [85, 110, 24],
    [114, 140, 26],
    [141, 160, 22],
    [165, 207, 26],
  ],
  // [column, row, width, height]: brick blocks.
  blocks: [
    [49, 21, 4, 1],
    [72, 17, 3, 1],
    [130, 21, 3, 1],
    [184, 21, 5, 1],
  ],
  // [first column, last column, row]: spikes standing on the row below.
  spikes: [
    [67, 68, 22],
    [124, 125, 25],
    [176, 177, 25],
  ],
  // [column, row the beetle stands on]: beetles walk until a wall or an edge, then turn.
  beetles: [
    [44, 26],
    [98, 24],
    [106, 24],
    [155, 22],
    [192, 26],
  ],
  // [column, row]: glowseeds.
  seeds: [
    [10, 24],
    [12, 23],
    [14, 24],
    [32, 22],
    [33, 22],
    [50, 19],
    [51, 19],
    [73, 15],
    [83, 19],
    [112, 20],
    [131, 19],
    [145, 18],
    [163, 18],
    [186, 19],
    [187, 19],
  ],
  // Columns of the checkpoint lanterns, each standing on the ground there.
  checkpoints: [64, 90, 146, 170],
  // Where the moth starts and the door stands (column, row of the ground under it). The door
  // stands against the right wall, so it cannot be jumped over.
  start: [3, 26],
  door: [205, 26],
};

export { LEVEL };
