# Upgrade a game from retro-engine 0.1.0 to 0.6.0

An instruction for the developer (or coding agent) who maintains a game built on
retro-engine. It is game-agnostic: fill in every `<...>` placeholder for your game before
you hand it over. Everything the engine changed between 0.1.0 and 0.6.0 is in
`CHANGELOG.md`; this file lists only what a game has to do.

---

## Instruction

You are upgrading `<GAME_NAME>` in `<GAME_REPO_PATH>` from retro-engine 0.1.0 to 0.6.0.
The new engine copy is in `<ENGINE_COPY_PATH>` (the `engine-split` folder: `packages/core`,
`packages/nes`, `packages/web`, `tests/`, `CHANGELOG.md`, `README.md`).

### Rules

- Change only what the upgrade needs. No refactors, renames or new features on the way.
- Do not edit the engine packages. If something in the engine blocks the upgrade, stop and
  report it with the file, the error and what you tried.
- Behaviour must not change. Do not re-record replay tapes, golden files or expected hashes
  to make a test pass. A test that changes is a finding to report, not a file to update.
- Work on a branch `<BRANCH_NAME>`, in small commits (one per step below), and run the
  checks after each step.

### 0. Before you start

1. Run the game's full check and record the result: `<GAME_TEST_COMMAND>` (unit,
   regression, replay/golden suites) and `<GAME_BUILD_COMMAND>`. If anything already fails,
   stop and report it; the upgrade must start from green.
2. Note the engine package names and how the game depends on them (`<ENGINE_DEP_STYLE>`,
   e.g. workspace folders under `packages/`, or `file:` dependencies). The packages are
   `@retro-engine/core`, `@retro-engine/nes` and `@retro-engine/web`.
3. List every engine import in the game:
   `grep -rn "@retro-engine/" <GAME_SOURCE_DIRS>`. Also look for deep imports into
   `@retro-engine/*/src/...` or `@retro-engine/*/dist/...`: only the package root is public.

### 1. Replace the engine

1. Replace `packages/core` and `packages/nes` with the 0.6.0 copies. Add `packages/web`
   only if the game will use the browser helpers (step 5); it depends on core and nes.
2. Set every `@retro-engine/*` dependency to `0.6.0`, add `packages/web` to `workspaces`
   if you added it, and run `<INSTALL_COMMAND>`.
3. Replace the engine's `tests/` copy if the game runs the engine suites in CI.
4. The packages' `tsconfig.json` extend `../../tsconfig.base.json`, which is the game's own
   base config. Confirm it still builds the engine (the engine is written for `strict`,
   `noUncheckedIndexedAccess`, `target` ES2020). Leave the game's `sourceMap` setting as it
   is; it only affects the game's own debugging.

### 2. Breaking changes to fix

Fix only the ones the grep from step 0.3 finds.

| Was (0.1.0)                                             | Now (0.6.0)                                                          | Since |
| ------------------------------------------------------- | -------------------------------------------------------------------- | ----- |
| `SpriteAtlas` (nes)                                     | `NesChrTileAtlas`                                                    | 0.2.0 |
| `NativeOamEntry`                                        | `NesOamEntry`                                                        | 0.2.0 |
| `NativeOamBuffer`                                       | `NesOamBuffer`                                                       | 0.2.0 |
| `console.renderOptions.spriteLimit = x`                 | `console.spriteLimit = x` (now part of snapshots)                    | 0.2.0 |
| `session.hashes[i]`                                     | `session.hashAt(i)`                                                  | 0.6.0 |
| `session.hashes.length`                                 | `session.hashCount`                                                  | 0.6.0 |
| last entry of `session.hashes`                          | `session.lastHash`                                                   | 0.6.0 |
| deep imports of `src/` or source maps from the packages | package root imports; packages no longer ship `src/` or `.map` files | 0.6.0 |

Stricter validation (0.4.2): `validateFrameInput` and `decodeTape` now throw `RangeError` on
malformed input (non-array `edges`/`commands`, edge direction other than 0/1, tapes over
`DEFAULT_MAX_TAPE_FRAMES`). Valid input is unaffected. If one of the game's own tapes or
fixtures now throws, report it: it was being misread before.

Then build and run the full check. Everything from step 0.1 must pass with identical
results.

### 3. Compatibility to confirm (no code change expected)

- Saved snapshots from 0.1.0 still restore: a missing `scrollSplits` means none, a missing
  `spriteLimit` means `true`. Restore `<SAVED_SNAPSHOT_FIXTURES>` and compare their hashes
  with the values recorded before the upgrade.
- `renderOptions.scanlineScroll` (a callback) still works and still overrides splits for its
  line, but it is not saved in snapshots. Note in the report where the game uses it
  (`<SCANLINE_SCROLL_USES>`). Do not migrate it in this upgrade.
- The game's input type: `GameModule`, `GameHarness`, `RealtimeDriver` and friends take an
  `Input` type parameter that defaults to `number`, so a game with number masks compiles
  unchanged.
- Old replay tapes: `decodeTape` reads version 1 (held-mask) tapes and raw tapes. Load
  `<EXISTING_TAPES>` through it and check they replay to the same hashes.

Commit. This is the point where the upgrade is complete: the game runs on 0.6.0 with no
behaviour change. Steps 4 and 5 are optional and each is its own commit.

### 4. Optional: adopt the new input and replay tools

Only if `<ADOPT_REPLAY_TOOLS: yes/no>`.

- `FrameInput` (`{ held, edges?, commands? }`) records taps shorter than a frame, which a
  number mask loses. Switching the game's `Input` type changes what is recorded: do it as a
  separate change, convert old tapes with `framesFromHeldMasks`, and confirm the converted
  tapes replay to the same hashes.
- `encodeTape` / `decodeTape` for saving tapes to files (versioned, run-length encoded).
- `recordBehavior` / `firstBehaviorDifference` and `observeNesConsole` for golden tests that
  do not depend on the state's shape.
- `ReplaySession` instead of a hand-written live-recording host: per-frame hashes, run
  snapshots, `startVerify()` (verification in time slices), watching the last run at 1-8x,
  `playTape()` for loaded tapes. Its records take about 13 bytes a frame.
- `RealtimeDriver`'s `onFrame` callback and `attach(harness)` if the game drives its own
  clock today only to get a per-frame hook or to switch harnesses.

### 5. Optional: adopt the browser helpers

Only if `<ADOPT_WEB_PACKAGE: yes/no>` and the game has a browser host.

- `ChipAudioSink` (Web Audio sink; songs and sound effects as data; pauses in hidden tabs).
- `bindInput` (keyboard, touch buttons, gamepad; `STANDARD_GAMEPAD`).
- `NesCanvas` and `runFrameLoop`.
- `PpuDebugViews` (nes) for a debug view: nametables, pattern tables, palettes, scroll
  segments, sprite boxes, sprites per line.

Replace the game's own version of a helper only where the engine's does the same job. Keep
the game's version, and say why in the report, where it does more.

### 6. Report

Write `<REPORT_PATH>` with:

1. The check results before and after (commands, pass/fail counts, golden/replay hashes).
2. Each breaking change found and how it was fixed (file:line).
3. The compatibility checks from step 3 and their results.
4. Which optional steps were done, and which were skipped and why.
5. Anything that behaved differently, with the frame or test where it showed up. Do not
   fix behaviour differences yourself; report them.
6. Engine issues found, if any, for the engine side to handle.

---

## Placeholders

| Placeholder                    | Meaning                                                       |
| ------------------------------ | ------------------------------------------------------------- |
| `<GAME_NAME>`                  | The game's name                                               |
| `<GAME_REPO_PATH>`             | Path to the game's repository                                 |
| `<ENGINE_COPY_PATH>`           | Path to the engine 0.6.0 copy                                 |
| `<BRANCH_NAME>`                | Branch for the upgrade                                        |
| `<GAME_TEST_COMMAND>`          | The game's full test command                                  |
| `<GAME_BUILD_COMMAND>`         | The game's build command                                      |
| `<INSTALL_COMMAND>`            | e.g. `npm install`                                            |
| `<ENGINE_DEP_STYLE>`           | How the game includes the engine today                        |
| `<GAME_SOURCE_DIRS>`           | The game's source folders to search                           |
| `<SAVED_SNAPSHOT_FIXTURES>`    | Snapshot files or fixtures saved under 0.1.0, or "none"       |
| `<SCANLINE_SCROLL_USES>`       | Where the game sets `renderOptions.scanlineScroll`, or "none" |
| `<EXISTING_TAPES>`             | Recorded replay tapes the game keeps                          |
| `<ADOPT_REPLAY_TOOLS: yes/no>` | Whether to do step 4                                          |
| `<ADOPT_WEB_PACKAGE: yes/no>`  | Whether to do step 5                                          |
| `<REPORT_PATH>`                | Where the upgrade report goes                                 |
