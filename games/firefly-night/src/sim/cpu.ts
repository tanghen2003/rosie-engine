// Slowdown: each logic frame's estimated CPU work goes through core's CycleBudget. While the
// work does not fit, video frames are lag frames: nothing moves and the picture holds. The
// budget lives in the state as plain data (CycleBudget.snapshot / restore), so lag frames
// replay exactly.
import { CycleBudget, CycleBudgetSnapshot, estimateWorkload } from '@rosie-engine/core';
import { CPU } from '../content/tuning.js';
import { State } from './state.js';

// One budget object, restored from the state before every use, so instances share nothing.
const budget = new CycleBudget(CPU.frameCycles, CPU.reserve);
const IDLE_BUDGET: CycleBudgetSnapshot = { remaining: null, fractionalPhase: 0, lags: 0 };

// The estimated cycles of the logic frame about to run.
function workload(s: State): number {
  return (
    estimateWorkload<'flies' | 'moths' | 'sparks' | 'running'>(CPU.weights, {
      flies: s.flies.count,
      moths: s.moths.count,
      sparks: s.sparks.count,
      running: s.player.vx !== 0,
    }) + s.extraCycles
  );
}

// Is this video frame a lag frame? With slowdown off, never (and the budget is emptied).
function lagFrame(s: State): boolean {
  if (!s.settings.slowdown) {
    s.cpu = IDLE_BUDGET;
    s.cycles = workload(s);
    return false;
  }
  budget.restore(s.cpu);
  if (budget.pendingCycles === null) s.cycles = workload(s);
  const lag = budget.shouldLag(s.cycles);
  s.cpu = budget.snapshot();
  return lag;
}

export { IDLE_BUDGET, workload, lagFrame };
