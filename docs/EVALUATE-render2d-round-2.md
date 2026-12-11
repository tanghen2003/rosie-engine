# Evaluate render2d for a 0.12 NES game: round 2

A follow-up to `docs/EVALUATE-render2d-for-nes-games.md` for a game whose first evaluation
stopped before measuring anything. Fill in every `<...>` placeholder before handing it over.

The first round established, for the game evaluated:

- The 0.12.0 baseline: builds, the game's own suites and the frozen replay corpus pass, and
  the bundle size and replay time are recorded. Only tooling failed: the locked dependency
  install (one package missing from the offline cache) and the test runner it provides.
- The picture is composed by the game's own presentation code (`SheetRenderer`, canvas
  layers), not by `NesConsole.render()`, so `useNesRender2d` alone changes nothing.
- A test-only adapter already projects the game's picture state onto a `VirtualPpu`: over
  the corpus it matched the shipped picture on all but a few frames, every one of them a UI
  overlay the PPU cannot express.
- The game's system palette differs from the engine's default `NES_COLORS` on most entries.
- Snapshots are rebuilt from tapes (no `NesConsole` snapshots, rewind or netplay), and the
  audio uses Web Audio directly.

This round measures what the first could not: the engine update on its own, then the same
picture drawn through render2d. Levels B and C (render2d drawing added, or `present`
rewritten) are **out of scope**: do them only when the game has a feature that needs them.

---

## Instruction

You are continuing the render2d evaluation of `<GAME_NAME>` in `<GAME_REPO_PATH>`. The
engine copy is in `<ENGINE_COPY_PATH>` (unpacked from `<ENGINE_ZIP>`). The first round's
report is `<ROUND_1_REPORT>`; reuse its baseline numbers instead of measuring them again.

### Rules

Everything in the Rules of `docs/EVALUATE-render2d-for-nes-games.md` holds, in particular:

- Do not change how the game looks, plays or sounds; do not touch the simulation or the
  audio; never re-record golden files, tapes or expected values. A difference is a finding.
- Do not edit the engine. Work on `<EVAL_BRANCH>`, one commit per step, and do not merge.
- Pass the game's own system palette everywhere a colour table is taken.
- If tooling is missing, record what could not run and why, carry on, and mark every
  result that depends on it **provisional**. Stop only if the game's own checks fail.

### 0. Dependencies (time-boxed)

Spend at most `<DEPENDENCY_TIMEBOX>` making the locked install work: add the missing
package to the offline cache (`npm cache add <tarball>` from a machine with registry
access, or the mirror the team uses), then `npm ci` and the full test runner. If it works,
run the full baseline once and compare it with round 1: it must agree. If it does not,
record why and go on; every later result is provisional until the full suite has run.

### 1. Engine update only, current renderer

1. Rename `@retro-engine/*` to `@rosie-engine/*` and point the game at the engine copy
   (`docs/UPGRADE-0.6-to-0.13.md`, step 1). Build the engine copy from its root
   (`npm install`, `npx tsc -b`). Adjust the game's own linker or build integration for the
   new scope; do not change the engine to fit it.
2. Run every check round 1 ran. Each replay result and frame hash must match round 1.
3. Measure as round 1 did: release and standalone bundle sizes, Node replay median of three
   runs (total and per frame).

Commit. This step has value even if render2d is never adopted: it is the upgrade the
first report recommended doing on its own.

### 2. A0: the picture through the PPU projection

Turn the test-only adapter into a drawing path that can run in the game (behind a flag,
off by default): each frame it fills a `VirtualPpu` from the published picture state, the
console renderer draws it, and every layer the PPU cannot express stays on its current
path and is composited as today.

Compare the **whole** frame the player sees, for every tape, against the current output:
report frames compared, frames identical, and for each differing frame its tape, frame and
pixel count, with the layer responsible. Round 1's UI overlay frames must now match,
because that layer is kept on its own path; any that do not are findings. Commit.

### 3. A1: the same projection drawn by render2d

Draw the projected PPU with `NesStageDraw` from `@rosie-engine/nes/render2d`
(`new NesStageDraw().draw(ppu, systemPalette, stage, options)`, with the game's own system
palette and its scroll and sprite-limit options) into a `Stage` of the picture's size, and
composite the other layers on top as in A0. Compare the whole frame again, every tape,
against the current output and against A0. Commit.

### 4. Costs

Measure for step 1, A0 and A1, on the same machine, alternating runs to limit noise:

- Release and standalone bundle sizes.
- Node replay, median of three runs, total and per frame.
- In the browser, on `<BROWSER_TARGETS>` (slowest first): one minute of `<PLAY_SCENARIO>`,
  mean, p95 and worst frame time, and heap after the minute. Budget: `<FRAME_BUDGET_MS>`.
- Lines of game code changed, per step.

### 5. Report

Write `<REPORT_PATH>` in `<REPORT_LANGUAGE>`, in the shape of round 1's report:

1. Summary: step 1, A0 and A1 each **feasible / feasible with conditions / not feasible**,
   the recommendation, and which results are provisional and why.
2. Dependencies: what was done and whether the full baseline now runs.
3. Per step: commits, the frame comparison (tapes, frames, identical, differences by
   layer), and the cost table:

   | Measure                        | 0.12.0 (round 1) | Step 1 | A0  | A1  |
   | ------------------------------ | ---------------- | ------ | --- | --- |
   | Release / standalone size      |                  |        |     |     |
   | Node replay, total / per frame |                  |        |     |     |
   | Browser mean / p95 / worst     |                  |        |     |     |
   | Heap after one minute          |                  |        |     |     |
   | Game lines changed             | 0                |        |     |     |

4. The layers kept outside the PPU, and what each would need to move into it (or why it
   should stay where it is).
5. Engine issues for the engine side, with how to reproduce them.
6. What adopting A1 would let the game do next, and what it would cost to keep.

---

## Placeholders

| Placeholder            | Meaning                                                     |
| ---------------------- | ----------------------------------------------------------- |
| `<GAME_NAME>`          | The game's name                                             |
| `<GAME_REPO_PATH>`     | Path to the game's repository                               |
| `<ENGINE_ZIP>`         | The engine zip handed over with this instruction            |
| `<ENGINE_COPY_PATH>`   | Where it was unpacked                                       |
| `<ROUND_1_REPORT>`     | The first evaluation's report and evidence                  |
| `<EVAL_BRANCH>`        | Throwaway branch for this round                             |
| `<DEPENDENCY_TIMEBOX>` | How long to spend on the locked install (e.g. half a day)   |
| `<BROWSER_TARGETS>`    | Browsers and devices to measure on, slowest first           |
| `<PLAY_SCENARIO>`      | A tape or play path heavy on sprites, scrolling and overlay |
| `<FRAME_BUDGET_MS>`    | Frame time to stay under (16.7 for 60 fps)                  |
| `<REPORT_PATH>`        | Where the report goes                                       |
| `<REPORT_LANGUAGE>`    | The report's language                                       |
