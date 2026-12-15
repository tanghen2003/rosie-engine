// @ts-check
// Which era draws what when the eras are mixed in one picture. Any era can take any part:
// 'nes', 'snes' or 'poly'. The parts are drawn in this order, back to front.
/** @typedef {'nes' | 'snes' | 'poly'} Era */
/** @typedef {'room' | 'foe' | 'player'} Part */

/** @type {Record<Part, Era>} */
const CAST = { room: 'nes', foe: 'poly', player: 'snes' };
/** @type {readonly Part[]} */
const PARTS = ['room', 'foe', 'player'];

export { CAST, PARTS };
