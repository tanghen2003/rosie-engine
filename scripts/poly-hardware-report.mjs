// Runs the four poly demos' bots under the hardware check (POLY_LIMITS_STRICT by default)
// and prints, per demo, the peak primitives and fill per frame and every rule that broke,
// with the number of frames it broke in. A survey for the budgets, not a test.
//   node scripts/poly-hardware-report.mjs [frames]
import { GameHarness } from '@rosie-engine/core';
import { HardwareCheck, POLY_LIMITS_STRICT } from '@rosie-engine/poly';

const DEMOS = [
  ['harbor-night', 'HarborNight', 'createBot'],
  ['cinder-tide', 'CinderTide', 'createBot'],
  ['lantern-duel', 'LanternDuel', 'createBot'],
  ['moonlit-gallery', 'MoonlitGallery', 'botInputs'],
];
const limit = Number(process.argv[2] ?? 3000);

for (const [dir, name, botName] of DEMOS) {
  const game = await import(`../demos/${dir}/src/game.mjs`);
  const bot = (await import(`../demos/${dir}/test/bot.mjs`))[botName]();
  const check = new HardwareCheck(POLY_LIMITS_STRICT);
  const broken = new Map();
  let peakPrims = 0,
    peakFill = 0;
  const module = {
    ...game[name],
    present(state, events, screen) {
      check.begin(screen.fb);
      game[name].present(state, events, screen);
      for (const v of check.end()) {
        const b = broken.get(v.rule) ?? { frames: 0, message: v.message };
        b.frames++;
        broken.set(v.rule, b);
      }
      peakPrims = Math.max(peakPrims, check.meter.primitives);
      peakFill = Math.max(peakFill, check.meter.weightedFill());
    },
  };
  const h = new GameHarness(module, new game.Screen(), 1);
  while (h.frame < limit) {
    const input = Array.isArray(bot) ? bot[h.frame] : bot(h.state);
    if (!input) break;
    if (h.advance(input).some((e) => e.type === 'exit')) break;
  }
  console.log(`${dir}: ${h.frame} frames, peak ${peakPrims} primitives, peak fill ${peakFill}`);
  for (const [rule, b] of broken) console.log(`  ${rule}: ${b.frames} frames (${b.message})`);
}
