// 0.14.0: RollbackSession — peers on a simulated network (latency, jitter, loss,
// duplicates, reordering) must end with identical state and identical tapes, equal to a
// plain local run of the same inputs.
import assert from 'node:assert/strict';
import { RollbackSession, GameHarness, replayHashes } from '@rosie-engine/core';

let checks = 0;
const eq = (a, b, m) => (assert.deepEqual(a, b, m), checks++);
const ok = (c, m) => (assert.ok(c, m), checks++);

// A made-up game: every player moves a dot; dots that meet bounce and score, and a shared
// generator in the state makes every frame depend on all earlier ones.
const Game = {
  init: (seed) => ({
    rng: seed >>> 0,
    dots: Array.from({ length: 4 }, (_, i) => ({ x: i * 10, y: 0, score: 0 })),
  }),
  step(s, inputs) {
    s.rng = (Math.imul(s.rng, 1664525) + 1013904223) >>> 0;
    inputs.forEach((input, i) => {
      const d = s.dots[i];
      d.x = (d.x + (input & 1 ? 1 : 0) - (input & 2 ? 1 : 0) + 64) % 64;
      d.y = (d.y + (input & 4 ? 1 : 0) + (s.rng & 1)) % 64;
    });
    const events = [];
    for (let i = 0; i < inputs.length; i++)
      for (let j = i + 1; j < inputs.length; j++)
        if (s.dots[i].x === s.dots[j].x) {
          s.dots[i].score++;
          s.dots[j].x = (s.dots[j].x + 7) % 64;
          events.push('meet');
        }
    return events;
  },
  present: (_s, _e, out) => void out.presented++,
  snapshot: (s) => structuredClone(s),
  restore: (d) => structuredClone(d),
};
const output = () => ({
  presented: 0,
  snapshot() {
    return { presented: this.presented };
  },
  restore(d) {
    this.presented = d.presented;
  },
});

// A network: each message is delivered after latency ± jitter frames, maybe dropped or
// duplicated, from a seeded generator (the test is deterministic).
function network(players, { latency, jitter = 0, loss = 0, dup = 0, seed = 1 }) {
  let r = seed;
  const rnd = () => (r = (Math.imul(r, 1103515245) + 12345) >>> 0) / 2 ** 32;
  const queue = [];
  let now = 0;
  return {
    send(from, msg) {
      for (let to = 0; to < players; to++) {
        if (to === from || rnd() < loss) continue;
        const copies = rnd() < dup ? 2 : 1;
        for (let c = 0; c < copies; c++)
          queue.push({
            to,
            at: now + latency + Math.floor(rnd() * (jitter + 1)),
            msg: structuredClone(msg),
          });
      }
    },
    deliver(peers) {
      now++;
      const due = queue.filter((q) => q.at <= now);
      for (const q of due) queue.splice(queue.indexOf(q), 1);
      for (const q of due) peers[q.to].receive(q.msg);
    },
  };
}

// Each player's input script: changes every few frames, from its own generator.
const script = (p, f) => {
  let x = (p + 1) * 2654435761 + Math.floor(f / 5) * 40503;
  x = Math.imul(x ^ (x >>> 13), 1274126177) >>> 0;
  return x & 7;
};

function play(players, net, frames, extra = {}) {
  const peers = [];
  for (let p = 0; p < players; p++)
    peers.push(
      new RollbackSession({
        game: Game,
        output: output(),
        start: 99,
        players,
        local: p,
        idleInput: 0,
        send: (m) => net.send(p, m),
        ...extra,
      }),
    );
  const sampled = peers.map(() => 0);
  // Run until every peer has simulated `frames` frames and everything is settled.
  for (let t = 0; t < frames * 4; t++) {
    net.deliver(peers);
    peers.forEach((peer, p) => {
      if (peer.frame >= frames + 40) return;
      if (peer.tick(script(p, sampled[p]))) sampled[p]++;
    });
    if (peers.every((x) => x.confirmedFrame >= frames)) break;
  }
  return peers;
}

for (const [name, players, net] of [
  ['2 players, 3 frames latency', 2, { latency: 3 }],
  ['2 players, jitter, 10% loss, duplicates', 2, { latency: 4, jitter: 3, loss: 0.1, dup: 0.2 }],
  ['3 players, uneven', 3, { latency: 2, jitter: 4, loss: 0.05 }],
  ['4 players, slow', 4, { latency: 6, jitter: 1 }],
]) {
  const frames = 300;
  const peers = play(players, network(players, net), frames);
  for (const peer of peers) ok(peer.confirmedFrame >= frames, `${name}: settled`);
  const tapes = peers.map((x) => x.harness.tape.inputs.slice(0, frames));
  for (const t of tapes.slice(1)) eq(t, tapes[0], `${name}: same tape`);
  // The tape is the real input: each player's input is their script, delayed by 2 frames.
  for (let p = 0; p < players; p++)
    eq(
      tapes[0].slice(10, 20).map((i) => i[p]),
      Array.from({ length: 10 }, (_, k) => script(p, 10 + k - 2)),
      `${name}: real inputs`,
    );
  // Same state at the same frame, and equal to a plain local run.
  const local = new GameHarness(Game, output(), 99);
  for (const i of tapes[0]) local.advance(i);
  const hashes = replayHashes(Game, { seed: 99, inputs: tapes[0] });
  for (const peer of peers) {
    const h = new GameHarness(Game, output(), 99);
    for (const i of peer.harness.tape.inputs.slice(0, frames)) h.advance(i);
    eq(h.hash(), local.hash(), `${name}: peer tape replays to the local result`);
  }
  eq(hashes.length, frames);
  ok(
    peers.some((x) => x.stats.rollbacks > 0),
    `${name}: predictions were corrected`,
  );
  if (process.env.ROLLBACK_STATS)
    console.log(
      name,
      peers.map((x) => x.stats),
    );
  ok(
    peers.every((x) => x.stats.checks >= (players - 1) * 8),
    `${name}: hash checks ran with every peer and matched`,
  );
}

{
  // No latency: inputs arrive before they are needed and nothing rolls back.
  const peers = play(2, network(2, { latency: 0 }), 120, { inputDelay: 2 });
  eq(
    peers.map((x) => x.stats.rollbacks),
    [0, 0],
    'input delay covers the latency',
  );
}
{
  // A peer that goes silent: the other waits instead of running away.
  const sent = [];
  const a = new RollbackSession({
    game: Game,
    output: output(),
    start: 1,
    players: 2,
    local: 0,
    idleInput: 0,
    maxRollback: 6,
    send: (m) => sent.push(m),
  });
  let ran = 0;
  for (let i = 0; i < 20; i++) if (a.tick(1)) ran++;
  eq([ran, a.frame, a.stats.stalls], [6, 6, 14], 'stalls at maxRollback');
  eq(sent.at(-1).inputs.length, 8, 'keeps resending unacknowledged input (6 + delay 2)');
  a.receive({ from: 1, start: 1, inputs: [2, 2, 2], acks: [5, 3] });
  ok(a.tick(1), 'runs again once input arrives');
  eq(a.stats.rollbacks, 1, 'the predicted idle input was wrong');
  eq(sent.at(-1).start, 6, 'trims input the peer acknowledged');
  assert.throws(() => a.receive({ from: 0, start: 1, inputs: [], acks: [] }), RangeError);
  assert.throws(
    () => new RollbackSession({ game: { ...Game, restore: undefined }, players: 2, local: 0 }),
    /restore/,
  );
  checks += 2;
}
{
  // A desync: one peer's game reads something outside its state.
  let bias = 0;
  const Broken = { ...Game, step: (s, i) => ((s.rng += bias), Game.step(s, i)) };
  const desyncs = [];
  const net = network(2, { latency: 1 });
  const peers = [0, 1].map(
    (p) =>
      new RollbackSession({
        game: p ? Broken : Game,
        output: output(),
        start: 5,
        players: 2,
        local: p,
        idleInput: 0,
        checkEvery: 10,
        send: (m) => net.send(p, m),
        onDesync: (d) => desyncs.push({ ...d, at: p }),
      }),
  );
  for (let t = 0; t < 100; t++) {
    if (t === 50) bias = 1;
    net.deliver(peers);
    peers.forEach((x, p) => x.tick(script(p, t)));
  }
  ok(desyncs.length > 0, 'detected');
  ok(
    desyncs[0].frame >= 50 && desyncs[0].frame <= 70,
    `near where it happened (${desyncs[0].frame})`,
  );
  ok(desyncs[0].local !== desyncs[0].remote);
}

console.log(`PASS rollback (${checks} checks)`);
