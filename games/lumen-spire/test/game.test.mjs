// Integration: the assembled GameModule under GameHarness — a bot climbs, the session
// replays exactly, snapshots restore to identical pixels, and instances share nothing.
import assert from 'node:assert/strict';
import { GameHarness, replayHashes, firstDivergence } from '@rosie-engine/core';
import { NesConsole, NES_BUTTON } from '@rosie-engine/nes';
import {
  LumenSpire,
  createLumenSpire,
  prepareConsole,
  score,
  SYSTEM_PALETTE,
} from '../dist/index.js';
import { createTower, PLATFORM_GAP } from '../dist/sim/tower.js';

const { A, Left, Right, Start } = NES_BUTTON;
let checks = 0;
const ok = (c, m) => (assert.ok(c, m), checks++);
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const newConsole = () => {
  const c = new NesConsole(SYSTEM_PALETTE, 'four');
  prepareConsole(c);
  return c;
};
const tower = createTower();

// A bot that reads the tower and climbs: aim for the nearest ledge on the next row up.
function bot(state, frame) {
  if (state.phase !== 1)
    return frame % 20 === 0 ? { held: Start, edges: [{ button: Start, down: true }] } : { held: 0 };
  const p = state.player;
  const row = tower.platformRow(state.levelSeed, Math.round(-p.y / 256 / PLATFORM_GAP) + 1);
  const px = p.x / 256 + 4;
  let best = null;
  row.forEach((t, c) => {
    if (t && (best === null || Math.abs(c * 8 + 4 - px) < Math.abs(best * 8 + 4 - px))) best = c;
  });
  const dx = best === null ? 0 : best * 8 + 4 - px;
  let held = Math.abs(dx) > 6 ? (dx < 0 ? Left : Right) : 0;
  const jump = p.onGround && Math.abs(dx) < 40;
  if (jump || p.vy < 0) held |= A;
  return jump ? { held, edges: [{ button: A, down: true }] } : { held };
}

// 1. Play, record, replay.
const h = new GameHarness(LumenSpire, newConsole(), 0xc0ffee);
const live = [];
let falls = 0,
  maxRow = 0,
  maxScore = 0;
for (let f = 0; f < 6000; f++) {
  const ev = h.advance(bot(h.state, f));
  live.push(h.hash());
  if (ev.some((e) => e.type === 'fall')) falls++;
  maxRow = Math.max(maxRow, Math.floor(h.state.height / 5));
  maxScore = Math.max(maxScore, score(h.state));
}
ok(maxRow >= 30, `bot climbs at least 30 ledges (got ${maxRow})`);
ok(falls >= 1, 'the darkness eventually catches the bot');
eq(firstDivergence(live, replayHashes(LumenSpire, h.tape)), 0, 'replay matches on every frame');
eq(
  firstDivergence(live, replayHashes(LumenSpire, JSON.parse(JSON.stringify(h.tape)))),
  0,
  'JSON tape replays',
);
eq(
  firstDivergence(live, replayHashes(createLumenSpire(), h.tape)),
  0,
  'a second instance gives the same run',
);

// 2. Snapshot mid-run, restore into a fresh console, continue: same hashes and pixels.
{
  const a = new GameHarness(LumenSpire, newConsole(), 7);
  for (let f = 0; f < 900; f++) a.advance(bot(a.state, f));
  const b = GameHarness.restore(
    LumenSpire,
    new NesConsole(SYSTEM_PALETTE, 'four'),
    JSON.parse(JSON.stringify(a.snapshot())),
  );
  eq(b.hash(), a.hash());
  for (let f = 900; f < 1500; f++) {
    const input = bot(a.state, f);
    a.advance(input);
    b.advance(structuredClone(input));
    if (f % 100 === 0) eq(b.hash(), a.hash(), `frame ${f}`);
  }
  const render = (harness) => {
    const c = new NesConsole(SYSTEM_PALETTE, 'four');
    c.restore(harness.snapshot().output);
    return Buffer.from(c.render());
  };
  ok(render(a).equals(render(b)), 'restored console renders the same frame');
}

// 3. A tap shorter than a frame still jumps; holding without a press does not.
{
  const g = new GameHarness(LumenSpire, newConsole(), 1);
  g.advance({
    held: 0,
    edges: [
      { button: Start, down: true },
      { button: Start, down: false },
    ],
  });
  for (let i = 0; i < 3; i++) g.advance({ held: 0 });
  const ev = g.advance({
    held: 0,
    edges: [
      { button: A, down: true },
      { button: A, down: false },
    ],
  });
  ok(ev.some((e) => e.type === 'jump') && g.state.player.vy < 0, 'sub-frame tap jumps');
  const g2 = new GameHarness(LumenSpire, newConsole(), 1);
  g2.advance({ held: Start, edges: [{ button: Start, down: true }] });
  for (let i = 0; i < 3; i++) g2.advance({ held: A });
  ok(g2.state.player.onGround, 'holding jump without a press does not jump');
}

console.log(`PASS game (${checks} checks; bot reached ledge ${maxRow}, best score ${maxScore})`);
