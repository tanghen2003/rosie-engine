// render2d Phase 12: windows. Every window combination on a command against a reference,
// spans per row, mosaic and math together, the colour window's clip and prevent, errors.
import assert from 'node:assert/strict';
import { Stage, rgba } from '@rosie-engine/render2d';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);
const throws = (f, re, m) => (assert.throws(f, re, m), checks++);

const W = 40,
  H = 12;
const words = (s) => new Uint32Array(s.render().slice().buffer);
const BG = (rgba(0, 0, 0) | 0xff000000) >>> 0,
  A = (rgba(250, 120, 10) | 0xff000000) >>> 0;

const covers = (use, s1, s2, x) => {
  const in1 = x >= s1.left && x <= s1.right,
    in2 = x >= s2.left && x <= s2.right;
  const v1 = use.w1 === 'outside' ? !in1 : in1,
    v2 = use.w2 === 'outside' ? !in2 : in2;
  if (!use.w2) return v1;
  if (!use.w1) return v2;
  const l = use.logic ?? 'or';
  return l === 'or' ? v1 || v2 : l === 'and' ? v1 && v2 : l === 'xor' ? v1 !== v2 : v1 === v2;
};

// ---- every combination, fixed spans ----
const s1 = { left: 5, right: 20 },
  s2 = { left: 15, right: 30 };
const sides = [undefined, 'inside', 'outside'];
let combos = 0;
for (const w1 of sides)
  for (const w2 of sides)
    for (const logic of ['or', 'and', 'xor', 'xnor']) {
      if (!w1 && !w2 && logic !== 'or') continue;
      const use = { w1, w2, logic };
      const s = new Stage(W, H);
      s.begin(BG);
      s.windowSpans(s1, s2);
      s.rect(0, 0, W, H, A, { window: use });
      const got = words(s);
      const want = Array.from({ length: W }, (_, x) =>
        (w1 || w2) && covers(use, s1, s2, x) ? BG : A,
      );
      eq(Array.from(got.subarray(W * 3, W * 4)), want, JSON.stringify(use));
      combos++;
    }
ok(combos === 33);

// ---- spans per row; no spans set: empty ----
{
  const rows = Array.from({ length: H }, (_, y) => ({ left: y * 2, right: y * 2 + 5 }));
  const s = new Stage(W, H);
  s.begin(BG);
  s.windowSpans(rows);
  s.rect(0, 0, W, H, A, { window: { w1: 'inside' } });
  const got = words(s);
  for (const y of [0, 4, 11])
    eq(
      Array.from(got.subarray(y * W, y * W + W)),
      Array.from({ length: W }, (_, x) => (x >= y * 2 && x <= y * 2 + 5 ? BG : A)),
      `row ${y}`,
    );
  s.begin(BG);
  s.rect(0, 0, W, H, A, { window: { w1: 'inside' } });
  eq(words(s)[0], A, 'no spans: an empty window covers nothing');
  s.begin(BG);
  s.rect(0, 0, W, H, A, { window: { w1: 'outside' } });
  eq(words(s)[0], BG, '... so its outside is everything');
}

// ---- windows with mosaic, math and the sub screen ----
{
  const s = new Stage(W, H);
  s.begin(BG);
  s.windowSpans({ left: 0, right: 9 });
  s.composite({ math: { with: 'sub', fixed: rgba(1, 1, 1) } });
  s.rect(0, 0, W, H, A, { math: true });
  s.rect(0, 0, W, H, rgba(0, 0, 100), { screen: 'sub', window: { w1: 'inside' } });
  s.rect(30, 0, 10, H, rgba(9, 9, 9), { window: { w1: 'inside' }, mosaic: 4, layer: 1 });
  const p = words(s);
  eq(p[2], (rgba(251, 121, 11) | 0xff000000) >>> 0, 'sub hidden in the window: the fixed colour');
  eq(p[15], (rgba(250, 120, 110) | 0xff000000) >>> 0, 'sub shown');
  eq(p[35], (rgba(9, 9, 9) | 0xff000000) >>> 0, 'mosaic and window together');
}

// ---- the colour window ----
{
  const run = (cw, math = true) => {
    const s = new Stage(W, H);
    s.begin(BG);
    s.windowSpans({ left: 10, right: 19 });
    s.composite({ math: math ? { fixed: rgba(0, 0, 50) } : null, colorWindow: cw });
    s.rect(0, 0, W, H, A, { math: true });
    const p = words(s);
    return [p[5], p[15]];
  };
  const plus = (rgba(250, 120, 60) | 0xff000000) >>> 0,
    black = BG,
    blackPlus = (rgba(0, 0, 50) | 0xff000000) >>> 0;
  eq(run({ w1: 'inside', clip: 'inside' }), [plus, blackPlus], 'clip inside: black, then the math');
  eq(run({ w1: 'inside', clip: 'outside' }), [blackPlus, plus]);
  eq(run({ w1: 'inside', clip: 'always' }), [blackPlus, blackPlus]);
  eq(run({ w1: 'inside', prevent: 'inside' }), [plus, A], 'prevent inside: no math there');
  eq(run({ w1: 'inside', prevent: 'outside' }), [A, plus]);
  eq(run({ w1: 'inside', prevent: 'always' }), [A, A]);
  eq(run({ w1: 'inside', clip: 'inside' }, false), [A, black], 'clip without math');
  eq(run({ clip: 'inside' }), [plus, plus], 'no window chosen: never inside');
  eq(run({ clip: 'outside' }), [blackPlus, blackPlus], '... so always outside');
}

// ---- errors, begin, the GPU flag ----
{
  const s = new Stage(W, H);
  s.begin();
  throws(
    () => s.rect(0, 0, 1, 1, 0, { window: { w1: 'in' } }),
    /window w1 must be 'inside' or 'outside', not in/,
  );
  throws(() => s.rect(0, 0, 1, 1, 0, { window: { w2: 'out' } }), /window w2/);
  throws(
    () => s.rect(0, 0, 1, 1, 0, { window: { w1: 'inside', logic: 'nand' } }),
    /window logic must be or, and, xor or xnor, not nand/,
  );
  throws(
    () => s.composite({ colorWindow: { clip: 'sometimes' } }),
    /colorWindow clip must be never, inside, outside or always, not sometimes/,
  );
  throws(() => s.composite({ colorWindow: { prevent: 'x' } }), /colorWindow prevent/);
  throws(() => s.windowSpans([{ left: 0, right: 1 }]), /window 1: 1 spans, one per row \(12\)/);
  throws(() => s.windowSpans({ left: 0, right: 1 }, { left: 0.5, right: 1 }), /window 2 left/);
  // A window with neither side chosen is no window: still the GPU.
  s.rect(0, 0, 1, 1, 0, { window: {} });
  eq(s.frame().software, false);
  s.begin(BG);
  s.rect(0, 0, 1, 1, 0, { window: { w1: 'inside' } });
  ok(s.frame().software);
  s.begin(BG);
  s.composite({ colorWindow: { clip: 'always' } });
  ok(s.frame().software);
  // begin forgets the spans.
  s.begin(BG);
  s.windowSpans({ left: 0, right: W });
  s.begin(BG);
  s.rect(0, 0, W, H, A, { window: { w1: 'inside' } });
  eq(words(s)[0], A);
}

console.log(`render2d windows: ${checks} checks`);
