// Dev tool: plays scripted input and writes PNG screenshots of chosen frames.
//   node test/shots.mjs <outDir> <script>   script: "label:frames:buttons,..." e.g. "title:60:,go:1:Start"
import fs from 'node:fs';
import zlib from 'node:zlib';
import { GameHarness } from '@rosie-engine/core';
import { SnesConsole, SNES_BUTTON } from '@rosie-engine/snes';
import { SaltwindSaga, prepareConsole } from '../dist/index.js';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function png(rgba, w, h, scale = 2) {
  const raw = Buffer.alloc((w * scale * 4 + 1) * h * scale);
  let o = 0;
  for (let y = 0; y < h * scale; y++) {
    raw[o++] = 0;
    for (let x = 0; x < w * scale; x++) {
      const i = (((y / scale) | 0) * w + ((x / scale) | 0)) * 4;
      raw[o++] = rgba[i];
      raw[o++] = rgba[i + 1];
      raw[o++] = rgba[i + 2];
      raw[o++] = 255;
    }
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w * scale, 0);
  ihdr.writeUInt32BE(h * scale, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const [out, script] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const c = new SnesConsole();
prepareConsole(c);
const h = new GameHarness(SaltwindSaga, c, 12345);
let prev = 0;
for (const part of script.split(',')) {
  const [label, frames, buttons] = part.split(':');
  const held = (buttons || '')
    .split('+')
    .filter(Boolean)
    .reduce((m, b) => m | SNES_BUTTON[b], 0);
  for (let i = 0; i < Number(frames); i++) {
    const edges = [];
    for (const b of Object.values(SNES_BUTTON))
      if ((held & b) !== (prev & b)) edges.push({ button: b, down: !!(held & b) });
    h.advance(edges.length ? { held, edges } : { held });
    prev = held;
  }
  if (!label.startsWith('_')) {
    fs.writeFileSync(`${out}/${label}.png`, png(c.render(), 256, 224));
    const s = h.state;
    console.log(
      label,
      'frame',
      h.frame,
      'scene',
      s.scene,
      'map',
      s.map,
      'pos',
      s.player.x,
      s.player.y,
      s.battle ? `battle ${s.battle.phase}` : '',
      s.dialog ? 'dialog' : '',
    );
  }
}
