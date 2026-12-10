# Upgrade a game from retro-engine 0.6.0 to ROSIE 0.13.0

An instruction for the developer (or coding agent) who maintains a game built on
retro-engine (renamed ROSIE, Retro Online Sprite Interactive Engine, in 0.13.0). It is
game-agnostic: fill in every `<...>` placeholder for your game before
you hand it over. Everything the engine changed is in `CHANGELOG.md` (0.7.0 to 0.13.0);
this file lists only what a game has to do. For a game still on 0.1.0, follow
`UPGRADE-0.1-to-0.6.md` first.

Apart from the package rename (a search and replace), most games need no code change:
every other breaking change in this range is narrow, and the compiler reports each
affected line. Old snapshots and tapes keep working.

---

## Instruction

You are upgrading `<GAME_NAME>` in `<GAME_REPO_PATH>` from retro-engine 0.6.0 to ROSIE 0.13.0.
The new engine copy is in `<ENGINE_COPY_PATH>` (the `engine-split` folder: `packages/core`,
`packages/nes`, `packages/web`, `tests/`, `CHANGELOG.md`, `README.md`).

### Rules

- Change only what the upgrade needs. No refactors, renames or new features on the way.
  Deprecation warnings are not errors: leave deprecated APIs in place (step 4).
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
2. Record the hashes the game's golden and replay checks produce, so step 3 can compare
   them exactly.
3. List every engine import in the game: `grep -rn "@retro-engine/" <GAME_SOURCE_DIRS>`.

### 1. Replace the engine

1. Replace `packages/core`, `packages/nes` and (if the game has it) `packages/web` with the
   0.13.0 copies. `web` now depends on `core` only.
2. **The packages are renamed** from `@retro-engine/*` to `@rosie-engine/*` (0.13.0); the
   code inside is unchanged by the rename. In the game's `package.json`, replace each
   `@retro-engine/core`, `@retro-engine/nes`, `@retro-engine/web` dependency with the
   `@rosie-engine/` name at `0.13.0`, and replace the scope in every import, including the
   `/retro` and `/lint` entry points: `@retro-engine/` → `@rosie-engine/` across
   `<GAME_SOURCE_DIRS>`, its tests, build scripts, lint and bundler config. Remove the old
   `node_modules/@retro-engine` links and run `<INSTALL_COMMAND>`. No new third-party
   dependency is needed. Afterwards `grep -rn "@retro-engine/"` over the game must find
   nothing.
3. Replace the engine's `tests/` copy if the game runs the engine suites in CI. The API
   reports (`api/`) are for the engine's own repository; a game does not need them.
4. `@rosie-engine/core` now has three entry points in its `exports`: `.`, `./retro` and
   `./lint`. A bundler or `moduleResolution` that reads `exports` (Bundler, Node16,
   NodeNext) resolves them; if the game uses an older resolution mode, report it.

### 2. Breaking changes to fix

Build first: every case below is a compile error or a failing test, so the build lists
them. Fix only the ones that appear.

| Was (0.6.0)                                                                                              | Now (0.13.0)                                                                                                                              | Since  |
| -------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| Package names `@retro-engine/core`, `/nes`, `/web`                                                       | `@rosie-engine/core`, `/nes`, `/web` (step 1.2)                                                                                           | 0.13.0 |
| Calling `game.restore(...)` through the `GameModule` type                                                | `restore` is optional: `game.restore?.(...)`. Games that implement it are unaffected                                                      | 0.8.0  |
| A `GameModule` with `prepare`, constructed directly                                                      | Prepare first: `await GameHarness.create(...)` / `ReplaySession.create(...)`, or `await prepareGame(game, start)`                         | 0.8.0  |
| `ObjectTable.forEachActive` / `SlotPool.visit` / `SlotPool.visitOwner` visitor returning `false` to stop | Return `STOP_VISIT` (from core) to stop; `false` now continues. A visitor returning another call's boolean by accident: drop the `return` | 0.10.0 |
| Matching `SlotPool` error messages (`native slot range`, `invalid native slot partition`)                | Messages now describe the problem (`slot range 3..40 (capacity 32)`, `slot 1 is not allowed for owner hud`); error types unchanged        | 0.11.0 |

`visitSlotRange` (the low-level visitor) keeps its old rule: `false` still stops it. Do not
change code that relies on that.

Then build and run the full check. Everything from step 0 must pass, and the hashes from
step 0.2 must be identical.

### 3. Compatibility to confirm (no code change expected)

- **Snapshots.** 0.10.0 added a `version` field to harness and `NesConsole` snapshots.
  Snapshots saved before (no `version`) still restore. Restore `<SAVED_SNAPSHOT_FIXTURES>`
  and compare their hashes with the values recorded before the upgrade. If the game hashes
  a whole `NesConsole` snapshot itself, that hash changes because of the new field: compare
  with `version` removed, and report it.
- **Tapes.** The tape file format id stays `retro-engine-tape` after the rename, so tape
  files are unchanged. `decodeTape` reads every earlier format. Load `<EXISTING_TAPES>` through the
  game's usual path and check they replay to the same hashes. `encodeTape` still writes
  version 2 for `FrameInput` tapes with a number seed, byte for byte as before.
- **Moved type.** `AudioSink` is now defined in core; `import { AudioSink } from
'@rosie-engine/nes'` still works.
- **Retro helpers.** `CycleBudget`, `FrameScheduler`, `MaskedTileLookup`, `ScrollCamera`
  (`followAxis`, `fixedPointTravel`, ...) and `SoundArbiter` are also available from
  `@rosie-engine/core/retro`. The main entry keeps exporting them throughout 1.x; changing
  the imports is optional (step 4).

Commit. This is the point where the upgrade is complete: the game runs on 0.13.0 with no
behaviour change. Steps 4 to 6 are optional, each its own commit, and none of them may
change a hash.

### 4. Optional: deprecations

Only if `<MIGRATE_DEPRECATIONS: yes/no>`. Deprecated APIs keep working through 1.x; the
editor shows them struck through, and each `@deprecated` note names the replacement:

- `buildOam` and `OAM_*` → `SpriteList`.
- `tileAddress`, `attributeAddress`, `attributeShift`, `mergeAttribute`, `metatileWrites`,
  `NesNametableMemory`, `NesVramQueue` → `TileLayer`.
- `NesPaletteRam` → `setPalettes` and the other palette helpers.
- `NesChrRam`, `chrTilePixel`, `spritePatternPixel` → `setTile`, `tilePixel`.
- `NesCanvas` → `ConsoleCanvas`.

Migrate one API at a time, and only where the game's output stays identical (compare the
game's golden or PPU hashes). Where the game's data comes from original tables (attribute
bytes, palette indices 0-31), the new helpers accept that form too: `SpriteList` takes raw
attribute bytes, `writePaletteEntries` takes 0-31 indices, `tilePixel` reads any buffer.
If a migration would change output, keep the deprecated API and report why.

### 5. Optional: determinism lint

Only if `<ADOPT_DETERMINISM_LINT: yes/no>`. Add `DETERMINISM_RULES` from
`@rosie-engine/core/lint` to the game's ESLint config for its simulation code
(`<SIM_SOURCE_GLOBS>`): `Math.random`, clocks, DOM, storage, and the Math functions engines
may approximate differently (`sin`, `cos`, `atan2`, `exp`, `log`, `pow`, `**`, ...). Do not
fix what it finds in this upgrade: list each finding in the report with file:line. A
finding in code that really is simulation is a cross-browser replay risk;
`fixedSin` / `fixedCos` / `fixedAtan2` / `isqrt` replace those functions, but that changes
results and needs its own change with new expected hashes.

### 6. Optional: new APIs

Only if `<ADOPT_NEW_APIS: yes/no>`, and only in new code or where output stays identical:
`TileLayer` and `drawBlock` (background in tile coordinates, metatiles), `SpriteList`
(sprites and metasprites by name), `setTile` / `encodeTile` (tiles drawn as text),
`setPalettes`, `NES_PAD` / `buttonSet` (input by button name), `channelMask`
(audio channels by name), `ConsoleCanvas` (draws any console).

### 7. Report

Write `<REPORT_PATH>` with:

1. The check results before and after (commands, pass/fail counts, golden/replay hashes).
2. Each breaking change found and how it was fixed (file:line), or "none".
3. The compatibility checks from step 3 and their results.
4. Which optional steps were done, and which were skipped and why; the lint findings from
   step 5 if it was done.
5. Anything that behaved differently, with the frame or test where it showed up. Do not
   fix behaviour differences yourself; report them.
6. Engine issues found, if any, for the engine side to handle.

---

## Placeholders

| Placeholder                        | Meaning                                                  |
| ---------------------------------- | -------------------------------------------------------- |
| `<GAME_NAME>`                      | The game's name                                          |
| `<GAME_REPO_PATH>`                 | Path to the game's repository                            |
| `<ENGINE_COPY_PATH>`               | Path to the engine 0.13.0 copy                           |
| `<BRANCH_NAME>`                    | Branch for the upgrade                                   |
| `<GAME_TEST_COMMAND>`              | The game's full test command                             |
| `<GAME_BUILD_COMMAND>`             | The game's build command                                 |
| `<INSTALL_COMMAND>`                | e.g. `npm install`, or the offline install the game uses |
| `<GAME_SOURCE_DIRS>`               | The game's source folders to search                      |
| `<SAVED_SNAPSHOT_FIXTURES>`        | Snapshot files or fixtures saved before, or "none"       |
| `<EXISTING_TAPES>`                 | Recorded replay tapes the game keeps                     |
| `<MIGRATE_DEPRECATIONS: yes/no>`   | Whether to do step 4                                     |
| `<ADOPT_DETERMINISM_LINT: yes/no>` | Whether to do step 5                                     |
| `<SIM_SOURCE_GLOBS>`               | The game's simulation source files, for step 5           |
| `<ADOPT_NEW_APIS: yes/no>`         | Whether to do step 6                                     |
| `<REPORT_PATH>`                    | Where the upgrade report goes                            |
