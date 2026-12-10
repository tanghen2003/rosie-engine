// Unit tests for the present layer: overlay text and splits, sprites, sound requests.
import assert from 'node:assert/strict';
import { NesConsole } from '@rosie-engine/nes';
import { createState, PX } from '../dist/sim/state.js';
import { createTower } from '../dist/sim/tower.js';
import { hudText, bannerText, splitsFor } from '../dist/present/overlay.js';
import { spriteEntries } from '../dist/present/sprites.js';
import { playEvents } from '../dist/present/audio.js';
import { present } from '../dist/present/present.js';
import { prepareConsole } from '../dist/present/console.js';
import { towerTile } from '../dist/present/playfield.js';
import { BG, SPR, SYSTEM_PALETTE } from '../dist/content/art.js';
import { SCREEN } from '../dist/content/tuning.js';
import { stateHash } from '@rosie-engine/core';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const tower = createTower();

// Overlay
{
  const s = createState(1);
  s.height = 12;
  s.bonus = 75;
  s.best = 40;
  eq(hudText(s), ' SCORE 000087       BEST 000087 ');
  eq(hudText(s).length, 32);
  s.frame = 0;
  eq(bannerText(s), ['LUMEN SPIRE', 'PRESS JUMP TO CLIMB']);
  s.frame = 32;
  eq(bannerText(s)[1], '', 'the prompt blinks');
  s.phase = 1;
  eq(bannerText(s), null, 'no banner during play');
  s.phase = 2;
  s.timer = 10;
  eq(bannerText(s), ['THE LANTERN FELL', ''], 'no prompt until the fall ends');

  s.phase = 1;
  s.scrolling = false;
  eq(splitsFor(s, -208, false), [{ line: 16, x: 0, y: -224 }]);
  s.scrolling = true;
  eq(
    splitsFor(s, -208, false)[1],
    { line: SCREEN.darkLine, x: 256, y: 240 - SCREEN.darkLine },
    'darkness band',
  );
  s.phase = 0;
  eq(
    splitsFor(s, -208, true).map((x) => x.line),
    [16, 96, 136],
    'banner, and no darkness on the title',
  );
}

// Sprites
{
  const s = createState(1);
  s.objects.clear();
  const cam = Math.floor(s.camY / 256);
  let oam = spriteEntries(s, cam);
  eq(
    oam.map((e) => [e.tile, e.attr]),
    [
      [SPR.idle, 0],
      [SPR.idle + 1, 0],
    ],
    'climber, two tiles',
  );
  eq(oam[1].y - oam[0].y, 8);
  s.player.facingLeft = true;
  s.player.onGround = false;
  eq(spriteEntries(s, cam)[0], { ...oam[0], tile: SPR.jump, attr: 0x40 }, 'jump frame, mirrored');
  s.phase = 2;
  eq(
    spriteEntries(s, cam).map((e) => e.attr & 0x80),
    [0x80, 0x80],
    'upside down after a fall',
  );
  s.objects.spawn(0, 31, { kind: 1, x: PX(40), y: s.camY - PX(4) }); // over the HUD: hidden
  s.objects.spawn(0, 31, { kind: 2, x: PX(60), y: s.camY + PX(50), vx: -5 });
  oam = spriteEntries(s, cam);
  eq(oam.length, 3);
  eq(
    [oam[2].tile & ~1, oam[2].attr],
    [SPR.wisp, 2 | 0x40],
    'wisp, palette 2, facing its direction',
  );
}

// Sound
{
  const c = new NesConsole(SYSTEM_PALETTE, 'four');
  playEvents(c.apu, [{ type: 'start', run: 1 }]);
  eq(c.apu.music?.track, 'climb');
  playEvents(c.apu, [{ type: 'jump' }]);
  eq(c.apu.sfx?.id, 'jump');
  playEvents(c.apu, [{ type: 'fall', score: 3 }]);
  eq([c.apu.music, c.apu.sfx?.id], [null, 'fall']);
}

// Playfield tiles and the whole present: it must not change the state.
{
  const s = createState(2);
  eq(
    [towerTile(tower, s.levelSeed, 0, 0), towerTile(tower, s.levelSeed, 0, 31)],
    [BG.wall, BG.wall],
  );
  eq(towerTile(tower, s.levelSeed, 0, 2), BG.ledgeLeft, 'floor starts at the wall');
  const c = new NesConsole(SYSTEM_PALETTE, 'four');
  prepareConsole(c);
  const snap = (x) => stateHash({ ...x, player: { ...x.player }, objects: x.objects.snapshot() });
  const before = snap(s);
  present(tower, s, [{ type: 'start', run: 1 }], c);
  eq(snap(s), before, 'present leaves the state unchanged');
  ok(c.ppu.read(0x2400) !== undefined && c.ppu.scrollSplits.length >= 1);
}

console.log(`PASS present (${checks} checks)`);
