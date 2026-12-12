// The layer rules of Firefly Night, checked on the source:
//   content  imports nothing local and no engine code
//   sim      imports content, sim and the engine (only the controller, NES_BUTTON / NES_PAD,
//            from nes); no I/O
//   present  imports content, sim, present and the engine
//   host     may import anything; nothing imports host
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../src/', import.meta.url));
const allowed = {
  content: [],
  sim: ['content', 'sim'],
  present: ['content', 'sim', 'present'],
  host: ['content', 'sim', 'present', 'host', '.'],
  '.': ['content', 'sim', 'present', '.'],
};
let checks = 0;
for (const layer of Object.keys(allowed)) {
  const dir = path.join(src, layer === '.' ? '' : layer);
  for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8');
    for (const m of text.matchAll(/import\s+(?:type\s+)?\{?([^}]*?)\}?\s+from\s+'([^']+)'/g)) {
      const spec = m[2],
        names = m[1];
      const where = `${layer}/${f} → ${spec}`;
      if (spec.startsWith('@rosie-engine/')) {
        if (layer === 'content') assert.fail(`content imports the engine: ${where}`);
        if (layer === 'sim' && spec === '@rosie-engine/nes')
          for (const n of names
            .split(',')
            .map((n) => n.trim())
            .filter(Boolean))
            assert.ok(['NES_BUTTON', 'NES_PAD'].includes(n), `${where}: ${n}`);
        checks++;
        continue;
      }
      const target = path.relative(src, path.resolve(dir, spec)).split(path.sep);
      const targetLayer = target.length > 1 ? target[0] : '.';
      assert.ok(allowed[layer].includes(targetLayer), `layer rule broken: ${where}`);
      checks++;
    }
    if (layer === 'sim' || layer === 'content')
      assert.ok(
        !/Math\.random|Date\.|performance\.|window\.|document\.|Math\.(sin|cos|pow|sqrt|exp|log)\b/.test(
          text,
        ),
        `${layer}/${f} must be pure`,
      );
  }
}
console.log(`PASS layers (${checks} imports checked)`);
