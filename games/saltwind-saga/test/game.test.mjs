// Integration: the assembled GameModule under GameHarness. A bot plays from the title to
// the ending; the run replays exactly from its tape; snapshots restore to identical
// pixels; every scene renders.
import assert from 'node:assert/strict';
import { GameHarness, replayHashes, firstDivergence } from '@rosie-engine/core';
import { SnesConsole } from '@rosie-engine/snes';
import { SaltwindSaga, prepareConsole, MAX_WIDTH } from '../dist/index.js';
import { MAPS, LEGEND } from '../dist/content/maps.js';
import { METATILES } from '../dist/content/tiles.js';
import { TEXT, ENEMIES, ITEMS, SKILLS, PARTY } from '../dist/content/data.js';
import { layoutPages, DIALOG_WIDTH, DIALOG_LINES } from '../dist/sim/dialog.js';
import { createBot } from './bot.mjs';

let checks = 0;
const ok = (c, m) => (assert.ok(c, m), checks++);
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const newConsole = () => {
  const c = new SnesConsole();
  prepareConsole(c);
  return c;
};

// 0. Content: every map row has the map's width, every map character is a metatile,
// and exits, NPCs and chests stand on the map.
for (const [id, m] of Object.entries(MAPS)) {
  const w = m.rows[0].length;
  ok(
    m.rows.every((r) => r.length === w),
    `${id}: rows are ${w} wide`,
  );
  for (const r of m.rows)
    for (const ch of r) ok(LEGEND[ch] in METATILES, `${id}: '${ch}' is a metatile`);
  for (const e of [...m.exits, ...m.npcs, ...m.chests])
    ok(e.y < m.rows.length && e.x < w, `${id}: inside`);
}

// Every message fits its window once wrapped, and wrapping keeps every word.
for (const [id, pages] of Object.entries(TEXT)) {
  const laid = layoutPages(pages);
  for (const page of laid) {
    const lines = page.split('\n');
    ok(lines.length <= DIALOG_LINES && lines.every((l) => l.length <= DIALOG_WIDTH), `${id}: fits`);
  }
  eq(
    laid.join(' ').split(/\s+/),
    pages.join(' ').split(/\s+/).filter(Boolean),
    `${id}: words kept`,
  );
}
// Names shown in battle and menu windows fit their columns.
for (const e of Object.values(ENEMIES)) ok(e.name.length <= 11, `${e.name} fits the enemy list`);
for (const i of Object.values(ITEMS)) ok(i.name.length <= 10, `${i.name} fits the item menu`);
for (const k of Object.values(SKILLS)) ok(k.name.length <= 9, `${k.name} fits the skill menu`);
for (const m of Object.values(PARTY)) ok(m.name.length <= 4, `${m.name} fits the party window`);

// 1. Play the whole game.
const h = new GameHarness(SaltwindSaga, newConsole(), 0x5a17);
const bot = createBot();
const live = [];
const seen = new Set();
let snap = null,
  snapPixels = null,
  ended = -1;
for (let f = 0; f < 40000; f++) {
  h.advance(bot(h.state));
  live.push(h.hash());
  const s = h.state;
  seen.add(s.scene);
  if (s.scene === 'battle' && s.battle.phase === 'run' && !snap && s.battle.anim) {
    snap = h.snapshot();
    snapPixels = Array.from(h.output.render());
  }
  if (s.scene === 'ending' && s.credits > 30) {
    ended = f;
    break;
  }
}
ok(ended > 0, `the bot reaches the ending (frame ${ended})`);
eq([...seen].sort(), ['battle', 'ending', 'field', 'title'], 'every main scene is visited');
ok(h.state.flags.bossBeaten && h.state.party.every((m) => m.level >= 5), 'boss beaten at level 5+');

// 2. Determinism: the tape replays to the same state hash on every frame.
eq(firstDivergence(live, replayHashes(SaltwindSaga, h.tape)), 0, 'replay matches on every frame');

// 3. A snapshot taken mid-battle restores to the same pixels, and continues identically.
ok(snap !== null, 'snapshot taken during an action');
const restored = GameHarness.restore(
  SaltwindSaga,
  new SnesConsole(),
  JSON.parse(JSON.stringify(snap)),
);
eq(Array.from(restored.output.render()), snapPixels, 'restored console renders the same frame');
const a = GameHarness.restore(SaltwindSaga, new SnesConsole(), snap);
const b = GameHarness.restore(SaltwindSaga, new SnesConsole(), snap);
for (let i = 0; i < 300; i++) {
  const input = { held: i % 4 < 2 ? 256 : 0 };
  a.advance(input);
  b.advance(input);
}
eq(a.hash(), b.hash(), 'two restores advance identically');
eq(Array.from(a.output.render()), Array.from(b.output.render()));

// 4. Instances share nothing: a second game from the same seed and inputs matches.
const again = new GameHarness(SaltwindSaga, newConsole(), 0x5a17);
for (let i = 0; i < 2000; i++) again.advance(h.inputAt(i));
eq(again.hash(), live[1999], 'a second run from the same tape matches');

// 5. Wide picture: the same tape on a MAX_WIDTH console gives the same state on every
// frame; in battle the middle 256 pixels above the menus are the 256 picture, moved right.
assert.throws(() => prepareConsole(new SnesConsole({ width: MAX_WIDTH + 1 })), RangeError);
assert.throws(() => prepareConsole(new SnesConsole({ height: 240 })), RangeError);
checks += 2;
{
  const wide = new SnesConsole({ width: MAX_WIDTH });
  prepareConsole(wide);
  const w = new GameHarness(SaltwindSaga, wide, 0x5a17);
  const n = new GameHarness(SaltwindSaga, newConsole(), 0x5a17);
  const ox = (MAX_WIDTH - 256) >> 1;
  let same = true,
    compared = 0;
  for (let i = 0; i <= ended; i++) {
    w.advance(h.inputAt(i));
    n.advance(h.inputAt(i));
    if (w.hash() !== live[i]) same = false;
    const s = w.state;
    if (i % 25 || s.scene !== 'battle' || s.battle.phase === 'intro') continue;
    if (wide.ppu.mosaicSize > 1 || wide.ppu.brightness !== 15) continue;
    const a = wide.render(),
      b = n.output.render();
    for (let y = 0; y < 144 && same; y++)
      for (let x = 0; x < 256; x++)
        if (a[(y * MAX_WIDTH + x + ox) * 4] !== b[(y * 256 + x) * 4]) {
          same = false;
          console.log('wide battle differs at frame', i, 'x', x, 'y', y);
          break;
        }
    compared++;
  }
  ok(same && compared > 20, `wide picture: same states, battles centered`);
}

console.log(`PASS saltwind saga game (${checks} checks, ending at frame ${ended})`);
