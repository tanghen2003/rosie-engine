// Era Rift's picture: the three eras put the blocks, the player and the foe at the same
// place; the rift shows each era's own pixels on its side; and a recorded session replays
// to the same states and pictures.
import assert from 'node:assert/strict';
import { GameHarness, firstDivergence, fnv32, replayHashes } from '@rosie-engine/core';
import { BAND, BLOCK, H, RIFT, ROOM, W } from '../src/content/room.mjs';
import { initState, SUB } from '../src/sim/rules.mjs';
import { PAD } from '../src/sim/pad.mjs';
import { EraRift, EraScreen } from '../src/game.mjs';
import { look } from '../src/present/look.mjs';
import { edgeAt } from '../src/present/screen.mjs';

const words = (bytes) => new Uint32Array(bytes.slice().buffer);
const screen = new EraScreen();
const ERAS = {
  nes: () => words(screen.nes.console.render()),
  snes: () => words(screen.snes.console.render()),
  poly: () => words(screen.poly.screen.render()),
};
const draw = (state) => screen.present({ ...initState(), ...state });

// The box [left, top, right, bottom] of the pixels where two pictures differ.
function changed(a, b, inside = () => true) {
  const box = [W, H, -1, -1];
  for (let i = 0; i < W * H; i++) {
    const x = i % W,
      y = (i / W) | 0;
    if (a[i] === b[i] || !inside(x, y)) continue;
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], y);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], y);
  }
  return box;
}
const near = (box, want, by, what) =>
  box.forEach((v, i) =>
    assert.ok(Math.abs(v - want[i]) <= by, `${what}: [${box}], expected about [${want}]`),
  );

// The player: drawing them or not (a blink) changes the same box in every era, on the
// floor and on both heights of ledge. The 3D figure has depth, so away from the middle of
// the room a little of its far side shows too: one pixel more room for it.
for (const [x, y] of [
  [90, 192],
  [40, 144],
  [128, 112],
  [215, 144],
])
  for (const [era, render] of Object.entries(ERAS)) {
    draw({ x: x * SUB, y: y * SUB, hurt: 0 });
    const shown = render();
    draw({ x: x * SUB, y: y * SUB, hurt: 4 });
    near(
      changed(shown, render()),
      [x - 6, y - 24, x + 5, y - 1],
      era === 'poly' ? 4 : 3,
      `${era} player at ${x},${y}`,
    );
  }

// The foe: the same for the pixels that change when it moves away. At t = 0 its studs are
// in front of and behind it, so the box is the ball's.
for (const [era, render] of Object.entries(ERAS)) {
  draw({ t: 0, x: 20 * SUB });
  const here = render();
  draw({ t: 114, x: 20 * SUB }); // far to the right
  const box = changed(here, render(), (x) => x < 160);
  near(box, [113, 47, 142, 76], 3, `${era} foe`);
}

// The blocks: the eye's plane keeps every block's front on its 16 x 16 cell. The top row
// of pixels of a ledge differs from what is above it in every era, at the same y.
{
  draw({ x: 90 * SUB, t: 300 });
  for (const [era, render] of Object.entries(ERAS)) {
    const px = render();
    for (let r = 1; r < ROOM.length; r++)
      for (let c = 0; c < ROOM[r].length; c++) {
        if (ROOM[r][c] !== '#' || ROOM[r + 1]?.[c] === '#' || r === ROOM.length - 1) continue;
        const at = (y) => px[y * W + c * BLOCK + 8];
        const bottom = (r + 1) * BLOCK;
        assert.notEqual(at(bottom - 1), at(bottom + 1), `${era}: under the block at ${c},${r}`);
      }
  }
}

// The rift: left of it NES pixels, then SNES, then 32-bit; at the ends one era alone.
for (const rift of [RIFT.min, 60, RIFT.start, 250, RIFT.max]) {
  draw({ rift, t: 77 });
  const all = words(screen.render()),
    [nes, snes, poly] = Object.values(ERAS).map((f) => f());
  const seen = { nes: 0, snes: 0, poly: 0 };
  for (let y = 0; y < H; y++) {
    const b = edgeAt(rift, y, 77),
      a = edgeAt(rift - BAND, y, 77);
    for (let x = 0; x < W; x++) {
      if ((x >= a - 3 && x < a) || (x >= b - 3 && x < b)) continue; // the bright line
      const era = x < a ? 'nes' : x < b ? 'snes' : 'poly';
      seen[era]++;
      const want = { nes, snes, poly }[era][y * W + x];
      assert.equal(all[y * W + x], want, `rift ${rift}: ${era} pixel ${x},${y}`);
    }
  }
  if (rift === RIFT.min) assert.deepEqual(seen, { nes: 0, snes: 0, poly: W * H });
  if (rift === RIFT.max) assert.deepEqual(seen, { nes: W * H, snes: 0, poly: 0 });
}

// Mixed: the NES room, with the SNES player over the 32-bit foe over it, each pixel from
// the era that draws that part.
{
  const state = { mixed: true, t: 40, x: 90 * SUB };
  draw(state);
  const mixed = words(screen.render()),
    l = look({ ...initState(), ...state });
  const alone = (view, part) => (view.present(l, [part]), words(view.output.render()));
  const room = alone(screen.nes, 'room'),
    foe = alone(screen.poly, 'foe'),
    player = alone(screen.snes, 'player');
  const seen = { room: 0, foe: 0, player: 0 };
  for (let i = 0; i < W * H; i++) {
    const part =
      player[i] !== screen.snes.key ? 'player' : foe[i] !== screen.poly.key ? 'foe' : 'room';
    seen[part]++;
    assert.equal(mixed[i], { room, foe, player }[part][i], `mixed: ${part} pixel ${i}`);
  }
  assert.ok(seen.player > 150 && seen.player < 400, `player pixels ${seen.player}`);
  assert.ok(seen.foe > 500 && seen.foe < 1000, `foe pixels ${seen.foe}`);
  // Every era can draw every part over another's room: its key color never shows.
  for (const view of [screen.nes, screen.snes, screen.poly]) {
    assert.ok(
      !alone(view, 'room')
        .subarray(0, W * H)
        .includes(view.key),
      'a room has no holes',
    );
    for (const part of ['foe', 'player']) {
      const drawn = alone(view, part)
        .subarray(0, W * H)
        .filter((c) => c !== view.key).length;
      assert.ok(drawn > 150 && drawn < 1000, `${part}: ${drawn} pixels`);
    }
  }
}

// A session: walk, jump and move the rift, half of it mixed; its tape gives the same states and pictures.
function session(inputs) {
  const h = new GameHarness(EraRift, new EraScreen(), 1),
    states = [],
    pictures = [];
  for (const input of inputs) {
    h.advance(input);
    states.push(h.hash());
    if (h.frame % 20 === 0) pictures.push(fnv32(h.output.render()));
  }
  return { h, states, pictures };
}
const inputs = Array.from({ length: 400 }, (_, f) => ({
  held: PAD.mask([f % 260 < 150 ? 'Right' : 'Left', f % 200 < 100 ? 'RiftRight' : 'RiftLeft']),
  edges: f % 45 === 0 ? [{ button: PAD.bit(f === 225 ? 'Mix' : 'Jump'), down: true }] : [],
}));
const live = session(inputs),
  again = session(inputs);
assert.equal(firstDivergence(live.states, replayHashes(EraRift, live.h.tape)), 0, 'replay');
assert.deepEqual(live.pictures, again.pictures, 'the same pictures');
console.log(`PASS era-rift eras: three eras aligned, ${inputs.length} frames replayed`);
