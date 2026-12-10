# Pilot, round 2: rerun the core replay API pilot on the release candidate's API

An instruction for the developer (or coding agent) of a game that ran the first pilot
(`PILOT-core-api.md`) on an earlier engine. It is game-agnostic: fill in every `<...>`
placeholder before you hand it over.

The first round found where the core API did not fit the game. The engine has changed
since, partly because of that report. This round answers one question for 1.0: **with the
API as it is now, which of the first round's failures are fixed, which remain, and does
anything new get in the way?** As before, the pilot lives in test code only and can be
deleted.

---

## Instruction

You are running round 2 of the pilot in `<GAME_REPO_PATH>`, on branch `<BRANCH_NAME>`.
The first round's report is `<ROUND_1_REPORT>` and its adapter is in `<ROUND_1_PILOT_DIR>`.

### Rules

All rules of `PILOT-core-api.md` apply unchanged. In short:

- Do not change game source (`<GAME_SOURCE_DIRS>`), assets, data, input formats, golden
  files, recorded tapes or expected hashes. All new code goes in `<PILOT_TEST_DIR>`.
- Do not edit the engine. An engine problem is a finding.
- A failing check is a valid result. Do not bend the adapter to make it pass.
- Run `<GAME_TEST_COMMAND>` before the first commit and after the last.

Time box: `<TIME_BOX>`. When it runs out, write the report with what you have.

### 0. Engine version

The game must be on ROSIE 0.13.0 (`UPGRADE-0.6-to-0.13.md`; the engine was called
retro-engine before 0.13.0). If the upgrade is not
done yet, do it first as its own branch and report; do not mix it into the pilot.

### 1. Update the adapter, using what changed

Start from the round 1 adapter. Change it only where the engine now offers what the first
round was missing, and record each change against the round 1 finding it addresses:

| Round 1 finding (typical)                                 | What the engine offers now                                                                                        | Since  |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------ |
| Loading is asynchronous                                   | `prepare(start)` on the `GameModule`; `await GameHarness.create(...)`, `ReplaySession.create(...)`, `prepareGame` | 0.8.0  |
| The run's identity is more than one number                | `Start` is any plain data (`<GAME_START>`)                                                                        | 0.8.0  |
| The state cannot be rebuilt from a snapshot               | `restore` is optional: without it, restore re-simulates the tape and checks the state hash                        | 0.8.0  |
| Inputs are not `FrameInput`, or the start is not a number | Tape version 3: `encodeTape` writes it; `decodeTape(data, { input, start })` with the game's validators           | 0.8.0  |
| Saved snapshots carry no format version                   | Harness and console snapshots have `version`; older ones still restore, newer ones are refused clearly            | 0.10.0 |

Leave `restore` out unless the game can rebuild its whole state. Do not convert the game's
input to `FrameInput`.

### 2. Rerun steps 1 to 6 of `PILOT-core-api.md`

Same tapes (`<EXISTING_TAPES>`), same snapshot frames (`<SNAPSHOT_FRAMES>`), same budget
(`<HASH_BUDGET_MS>`), so the two rounds compare directly. Two points need care:

- **Synchronous session creation.** `init(start)` must build the state synchronously after
  `prepare(start)` has finished. Restoring without `restore`, and `ReplaySession`'s
  "watch last run", re-simulate from the start, so they call `init` again for every
  restore. If the game can only create a session asynchronously even after its assets are
  loaded, that blocks both: say exactly which call is asynchronous and why (file:line), and
  whether it could be split into "load once" (async) and "create a session" (sync).
- **Restore by re-simulation.** Record how long `GameHarness.restore` takes at each
  snapshot frame without `restore`. That number decides whether the game needs its own
  `restore` for live use.

### 3. New checks for this round

1. **Determinism lint.** Run ESLint with `DETERMINISM_RULES` (from
   `@rosie-engine/core/lint`) over the game's simulation code (`<SIM_SOURCE_GLOBS>`), from
   a config file inside `<PILOT_TEST_DIR>`; do not change the game's own lint config. List
   every finding with file:line and whether it is really in the simulation. Fix nothing.
2. **Snapshot round trip through a file.** For one snapshot per tape:
   `JSON.stringify` → write to `<PILOT_TEST_DIR>` → read back → `GameHarness.restore` →
   continue the tape. The hashes must equal the uninterrupted run. Check that the saved
   file has `"version": 1`.
3. **Tape round trip through a file.** `encodeTape` → write → read → `decodeTape` with the
   game's validators → `replayHashes`. The hashes must equal the original run. Record the
   file size per minute of play.

### 4. Report

Write `<REPORT_PATH>`:

1. A table with one row per round 1 finding: round 1 result, round 2 result (fixed /
   still fails / partly), and the evidence (test, frame, file:line).
2. Each step's result in this round (pass, fail with first failing tape and frame, not
   reached), next to the round 1 result.
3. **New API friction**: anything that did not fit and was not in round 1, with file:line
   and whether you think the engine or the game should change.
4. Synchronous session creation: possible or not, and where it is blocked.
5. Determinism lint findings.
6. Measurements next to round 1: per-frame `step` and hash time, snapshot size, restore
   time (direct and by re-simulation), tape size.
7. Whether the game's own checks still pass unchanged (`<GAME_TEST_COMMAND>` before and
   after).
8. Your view, with reasons: what must change, in the engine or in the game, before the
   game could move its live recording and replay to the engine's tools.

Do not change anything outside `<PILOT_TEST_DIR>` and `<REPORT_PATH>`.

---

## Placeholders

| Placeholder           | Meaning                                                        |
| --------------------- | -------------------------------------------------------------- |
| `<GAME_REPO_PATH>`    | Path to the game's repository                                  |
| `<BRANCH_NAME>`       | Branch for this round                                          |
| `<ROUND_1_REPORT>`    | The first round's report                                       |
| `<ROUND_1_PILOT_DIR>` | The first round's pilot folder (adapter and checks)            |
| `<GAME_SOURCE_DIRS>`  | Game source folders that must not change                       |
| `<PILOT_TEST_DIR>`    | Folder for all pilot code of this round                        |
| `<GAME_TEST_COMMAND>` | The game's full test command                                   |
| `<TIME_BOX>`          | Maximum effort, e.g. one session                               |
| `<GAME_START>`        | What identifies a run: content, difficulty, progression, seeds |
| `<EXISTING_TAPES>`    | The tapes used in round 1                                      |
| `<SNAPSHOT_FRAMES>`   | The snapshot frames used in round 1                            |
| `<HASH_BUDGET_MS>`    | The per-frame hash budget used in round 1                      |
| `<SIM_SOURCE_GLOBS>`  | The game's simulation source files                             |
| `<REPORT_PATH>`       | Where this round's report goes                                 |
