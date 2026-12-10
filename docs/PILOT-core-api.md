# Pilot: run an existing game through the core replay API, in tests only

An instruction for the developer (or coding agent) of a game that already runs on
ROSIE (retro-engine before 0.13.0) but drives its own frame loop, input recording and replay. It is
game-agnostic: fill in every `<...>` placeholder before you hand it over. A game that has
already run this pilot uses `PILOT-round-2.md` to rerun it on a newer engine.

The purpose is evidence for the engine's 1.0 API: does `GameModule`, `GameHarness`,
`stateHash` and the replay tools fit a real game that was not written for them? The game
gains nothing it must keep, and loses nothing: the pilot lives in test code and can be
deleted.

---

## Instruction

You are running a pilot in `<GAME_REPO_PATH>`, on branch `<BRANCH_NAME>`, with
ROSIE `<ENGINE_VERSION>` (0.6.0 or later) already installed. Time box:
`<TIME_BOX>`. When the time box runs out, stop and write the report with what you have.

### Rules

- **Do not change game source** (`<GAME_SOURCE_DIRS>`), assets, data, input formats,
  golden files, recorded tapes or expected hashes. All new code goes in
  `<PILOT_TEST_DIR>`. If the pilot needs a change in game source to work at all, stop and
  report what and why instead of making it.
- Do not edit the engine. An engine problem is a finding for the report.
- Do not let the pilot replace or weaken an existing check. The game's own replay and golden
  suites stay as they are and must still pass at the end.
- A failing pilot is a valid result. Do not bend the adapter (special cases, skipped
  frames, loosened comparisons) to make a check pass; record why it fails.
- Commit per step. Run `<GAME_TEST_COMMAND>` before the first commit and after the last.

### 1. Adapter

In `<PILOT_TEST_DIR>/<ADAPTER_FILE>`, write a `GameModule` (from `@rosie-engine/core`)
that wraps the game's existing per-frame logic. It calls into game code; it does not copy
or rewrite it.

```ts
interface GameModule<State, Event, Output, Input = number, Start = number> {
  prepare?(start: Start): Promise<void>; // async loading before init: <GAME_LOAD_ENTRY>
  init(start: Start): State; // synchronous: <GAME_INIT_ENTRY>
  step(state: State, input: Input): readonly Event[]; // one logic frame: <GAME_STEP_ENTRY>
  present(state: State, events: readonly Event[], output: Output): void; // <GAME_PRESENT_ENTRY>, may be a no-op
  snapshot(state: State): unknown; // state → plain data (hashed every frame)
  restore?(data: unknown): State; // optional inverse of snapshot
}
```

- `Start` is the run's identity as plain data (`<GAME_START>`: e.g. content, difficulty,
  progression, every seed). Do not reduce it to one number.
- `prepare` (needs 0.8.0 or later) does the asynchronous work (assets,
  decoding) once per start; `init` must then build the state synchronously. If the game
  cannot build a state synchronously even after loading, report where.
- `restore` only if the game can rebuild its whole state from the snapshot. Without it the
  engine restores by re-simulating the tape from the start; leave it out rather than
  restoring part of the state.

- `Input` is the game's existing per-frame input value (`<GAME_INPUT_TYPE>`). Do not
  convert it to `FrameInput`.
- `step` must depend only on `state` and `input`. If the game's frame logic also reads a
  clock, a random source, a global or the host, list each one in the report; the adapter
  may pass a fixed value only when that is what the game's own replay does.
- `snapshot` must return plain data that `stateHash` accepts (objects, arrays, typed
  arrays, numbers, strings, booleans, null). If the game's state holds class instances,
  functions, maps, cycles or shared references, write the conversion in the adapter and
  list every case in the report: this is the main question of the pilot.
- Events: whatever the game already reports per frame (`<GAME_EVENTS>`), or an empty
  array if it has none.

### 2. Determinism through the harness

For each tape in `<EXISTING_TAPES>`:

1. Run it with `GameHarness` (`await GameHarness.create(module, output, start)`, then
   `advance` per frame) and with `replayHashes(module, tape)`. The per-frame hashes must be identical.
2. Run it twice; `firstDivergence` between the two runs must be 0.
3. Compare the end result with the game's existing golden result for that tape, using the
   game's own comparison (`<GAME_GOLDEN_CHECK>`). It must match. This shows the adapter
   runs the same game as the real host.

### 3. Snapshot and restore

For each tape, at frames `<SNAPSHOT_FRAMES>` (for example 1, a level transition, a boss,
the last frame):

1. `harness.snapshot()` → `structuredClone` → `GameHarness.restore(...)`, then continue
   the tape. The hashes after the restore must equal the uninterrupted run.
2. Also through `JSON.stringify` / `JSON.parse`, the way a save file would travel. JSON
   turns typed arrays into plain objects, so the adapter's `restore` must accept both; if it
   cannot, record it as friction rather than working around it in the check.
3. The same with `snapshot({ tape: false })`, only if the adapter has `restore`.
   Without `restore`, `GameHarness.restore` re-simulates the tape and checks that it reaches
   the snapshot's state; record how long that takes at each checkpoint.
4. Record the snapshot size (JSON bytes) and the time to take and to restore it.

### 4. Tape format

Encode each tape with `encodeTape` and decode it with `decodeTape`; the result must equal
the original inputs. A tape whose inputs are not `FrameInput`, or whose start is not a
number, is written as version 3; decode it with `decodeTape(data, { input, start })`, where
`input` and `start` validate the game's own types and throw `RangeError` otherwise. Record encoded size against the game's current format. Do not
replace the game's stored tapes.

### 5. Optional: ReplaySession

Only if steps 1–3 pass. Drive a `ReplaySession` with an injected `now`, `readInput` reading
from a tape, and `isRunStart` / `isRunEnd` from `<GAME_RUN_EVENTS>`. Check that `verify()`
reports divergence 0 and that `startReplay()` of the last run matches every hash. Record
`recordBytes` per frame.

### 6. Measurements

Per frame, averaged over all tapes: `step` time through the adapter compared with the game's
own loop, `stateHash(snapshot)` time, and snapshot size. A hash per frame must cost less
than `<HASH_BUDGET_MS>` ms to be usable live.

### 7. Report

Write `<REPORT_PATH>`:

1. Result of each step: pass, fail (first failing tape and frame) or not reached.
2. **API friction**, the main output. Every place where the core API did not fit the game:
   what the adapter had to convert, work around or could not express, with file:line in
   the adapter and the game code involved. Say for each one whether you think the engine or
   the game should change.
3. Hidden inputs found in step 1 (clocks, random, globals, host reads).
4. Measurements from steps 3, 4 and 6.
5. Whether the game's own checks still pass unchanged (`<GAME_TEST_COMMAND>` before and
   after).
6. Your view, with reasons: could the game move its live recording and replay to the
   engine's tools later, and what would it need first?

Do not change anything outside `<PILOT_TEST_DIR>` and `<REPORT_PATH>`.

---

## Placeholders

| Placeholder            | Meaning                                                                                                     |
| ---------------------- | ----------------------------------------------------------------------------------------------------------- |
| `<GAME_REPO_PATH>`     | Path to the game's repository                                                                               |
| `<BRANCH_NAME>`        | Branch for the pilot                                                                                        |
| `<ENGINE_VERSION>`     | Installed engine version (0.8.0 or later: `prepare`, plain-data start, optional `restore`, version 3 tapes) |
| `<TIME_BOX>`           | Maximum effort, e.g. one session                                                                            |
| `<GAME_SOURCE_DIRS>`   | Game source folders that must not change                                                                    |
| `<PILOT_TEST_DIR>`     | Folder for all pilot code                                                                                   |
| `<ADAPTER_FILE>`       | File name of the adapter                                                                                    |
| `<GAME_START>`         | What identifies a run: content, difficulty, progression, seeds                                              |
| `<GAME_LOAD_ENTRY>`    | The game's asynchronous loading, or "none"                                                                  |
| `<GAME_INIT_ENTRY>`    | How the game creates its initial state today                                                                |
| `<GAME_STEP_ENTRY>`    | The game's function or method for one logic frame                                                           |
| `<GAME_PRESENT_ENTRY>` | The game's render call, or "no-op"                                                                          |
| `<GAME_INPUT_TYPE>`    | The game's per-frame input value                                                                            |
| `<GAME_EVENTS>`        | Per-frame events the game reports, or "none"                                                                |
| `<EXISTING_TAPES>`     | The game's recorded tapes                                                                                   |
| `<GAME_GOLDEN_CHECK>`  | The game's existing golden comparison                                                                       |
| `<SNAPSHOT_FRAMES>`    | Frames to snapshot and restore at                                                                           |
| `<GAME_RUN_EVENTS>`    | Events that start and end a run (step 5)                                                                    |
| `<HASH_BUDGET_MS>`     | Per-frame hash budget, e.g. 1                                                                               |
| `<GAME_TEST_COMMAND>`  | The game's full test command                                                                                |
| `<REPORT_PATH>`        | Where the pilot report goes                                                                                 |
