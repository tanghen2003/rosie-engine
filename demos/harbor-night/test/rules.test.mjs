// Harbor Night's stealth rules, one at a time on hand-placed scenes: sight (range, view
// angle, walls, crates that hide only a low player), footsteps, searchlights, the alarm
// count, being caught and going back to the checkpoint, the manifest and the gate.
import assert from 'node:assert/strict';
import { initState, newRun } from '../src/sim/state.mjs';
import { step } from '../src/sim/step.mjs';
import { canSee } from '../src/sim/sight.mjs';
import { lightAt } from '../src/sim/awareness.mjs';
import { CELL_SHIFT, GUARD, RUN } from '../src/content/tuning.mjs';
import { MANIFEST } from '../src/content/guards.mjs';
import { PAD } from '../src/sim/pad.mjs';

const at = (cell) => (cell << CELL_SHIFT) + 512;
const IDLE = { held: 0 };
const LOW = { held: PAD.bit('Crouch') };
let checks = 0;

// A run in play with every guard parked out on the water facing out to sea, unless placed.
function scene() {
  const s = initState();
  newRun(s);
  for (const g of s.guards)
    [g.x, g.y, g.facing, g.base, g.mode, g.timer] = [at(0), at(13), 1024, 1024, 'look', 1e6];
  return s;
}
const place = (o, col, row) => ([o.x, o.y] = [at(col), at(row)]);
const types = (events) => events.map((e) => e.type);

// Sight: range, angle, walls, crates.
{
  const g = { x: at(13), y: at(3), facing: 0 }; // in the yard, facing east
  const p = { x: at(16), y: at(3), crouch: false };
  assert.ok(canSee(g, p) > 0, 'sees a standing player 3 cells ahead');
  p.crouch = true;
  assert.ok(canSee(g, p) > 0, 'and a low one at 3 cells');
  [p.x, p.crouch] = [at(17), true];
  assert.equal(canSee(g, p), -1, 'not a low player at 4 cells');
  p.crouch = false;
  assert.ok(canSee(g, p) > 0, 'but a standing one at 4 cells');
  [p.x, p.y] = [at(11), at(3)];
  assert.equal(canSee(g, p), -1, 'nothing behind it');
  const w = { x: at(9), y: at(3), facing: 0 };
  [p.x, p.y] = [at(12), at(3)];
  assert.equal(canSee(w, p), -1, 'walls block sight');
  const c = { x: at(9), y: at(6), facing: 2048 }; // facing west over the crate at (8, 6)
  [p.x, p.y, p.crouch] = [at(7), at(6), false];
  assert.ok(canSee(c, p) > 0, 'a crate does not hide a standing player');
  p.crouch = true;
  assert.equal(canSee(c, p), -1, 'a crate hides a low player');
  checks += 8;
}

// Suspicion: a guard that keeps seeing the player goes to look, then gives chase; the
// harbour counts one alert.
{
  const s = scene();
  place(s.guards[0], 3, 3);
  [s.guards[0].facing, s.guards[0].mode] = [0, 'patrol'];
  place(s.player, 7, 3);
  s.guards[0].mode = 'scan';
  s.guards[0].base = 0;
  const seen = [];
  for (let i = 0; i < 60 && !s.alarm; i++) seen.push(...types(step(s, IDLE)));
  assert.ok(s.alarm, 'the guard gives chase');
  assert.equal(s.guards[0].mode, 'chase');
  assert.equal(s.detections, 1);
  assert.equal(seen.filter((t) => t === 'alarm').length, 1);
  checks += 4;
}

// Footsteps: walking near a guard draws it; keeping low does not.
{
  const s = scene();
  place(s.guards[1], 13, 2);
  s.guards[1].facing = 3072; // facing north, away from the player
  place(s.player, 14, 4);
  assert.deepEqual(types(step(s, LOW)), [], 'low steps are silent');
  assert.equal(s.guards[1].mode, 'look');
  assert.ok(types(step(s, { held: PAD.bit('Right') })).includes('heard'), 'walking is heard');
  assert.equal(s.guards[1].mode, 'search');
  checks += 4;
}

// Searchlights: standing in the spot alerts the harbour.
{
  const s = scene();
  const [x, y] = lightAt(0, s.runFrames + 1);
  [s.player.x, s.player.y] = [x, y];
  const t = types(step(s, IDLE));
  assert.ok(t.includes('spotted') && t.includes('alarm'), 'the searchlight spots the player');
  checks += 1;
}

// Caught: the pause, then the last checkpoint with the manifest as it was saved there.
{
  const s = scene();
  place(s.player, MANIFEST[0], MANIFEST[1] + 1);
  const pick = types(
    step(s, { held: PAD.bit('Up') }).concat(
      ...Array.from({ length: 60 }, () => step(s, { held: PAD.bit('Up') })),
    ),
  );
  assert.ok(
    s.manifest && pick.includes('pickup') && pick.includes('checkpoint'),
    'the manifest saves the run',
  );
  const saved = { ...s.checkpoint };
  place(s.player, 5, 3);
  place(s.guards[0], 5, 3);
  s.guards[0].y += GUARD.catch >> 1;
  assert.ok(types(step(s, IDLE)).includes('caught'));
  s.manifest = false; // lost in the scuffle; the checkpoint still has it
  for (let i = 1; i < RUN.caughtFrames; i++) assert.deepEqual(types(step(s, IDLE)), []);
  assert.ok(types(step(s, IDLE)).includes('retry'));
  assert.deepEqual([s.player.x, s.player.y, s.manifest, s.caught], [saved.x, saved.y, true, 1]);
  checks += 4;
}

// The gate: closed without the manifest, the end of the run with it.
{
  const s = scene();
  place(s.player, 21, 1);
  for (let i = 0; i < 60; i++) step(s, { held: PAD.bit('Up') });
  assert.equal(s.phase, 'play', 'no exit without the manifest');
  s.manifest = true;
  let exit = null;
  for (let i = 0; i < 60 && !exit; i++)
    exit = step(s, { held: PAD.bit('Up') }).find((e) => e.type === 'exit');
  assert.ok(exit && s.phase === 'clear', 'the gate ends the run');
  assert.equal(exit.detections, 0);
  checks += 3;
}

console.log(`PASS harbor-night rules: ${checks} checks`);
