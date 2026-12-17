# Plan: a small game played within the NES hardware limits

Status (2026-12-12): P0–P5 done; P5's live page (GitHub Pages or itch.io) is not done. The README
has a games table, a dawn animation and an "emulated / not emulated" limits table;
`docs/media/firefly-night-*.png` is produced by `npm run media`. Branch `nes-limits-demo`. Added
since: a switch to vertical mirroring (a plane of 30 rows); when the night ends the camera pans up
to the morning sky, and rows at the edge come out wrong; the panel can emulate TV overscan. Added
after that: a four-screen switch (a plane of 60 rows, where the same pan has no errors), a "look
up" switch (pan up at any time), a slower pan (1 px up, 2 px down per frame), and tall trees and
clouds that make the scrolling visible. Added later still: a horizontal mirroring option (plane
32x60; scrolling left and right garbles the right edge, and the left 8 px are hidden by the mask).

Related plan: `PLAN-limits.md` (making the limits into switches that can be relaxed). That one is
"how to relax them"; this one is "let people see the limits while they play". This game uses only
existing engine features, and changes the engine as little as possible.

## Purpose

Make a **playable** original small game that shows one thing in the README and online: an NES game
made on ROSIE flickers, drops sprites and slows down like the real console, and all of it can be
switched, measured and replayed.

- Game first, showcase second. Open the page and play: there is a score, a win and a loss; the
  limits appear naturally during play, with no explanation to read first.
- Beside it is a "hardware panel" that can be collapsed. Open it to see the numbers, and to switch
  off the limits one by one for comparison.
- Nothing shows this now: lumen-spire turns `spriteLimit` off (`present/console.ts`); only
  saltwind-saga (SNES) has it on.
- The positioning stays the same: "new retro games made within real hardware limits", not "100%
  accurate".
- Graphics, characters and gameplay are all original, and draw on no existing game.

## The game: Firefly Night (working title)

A small action game on a single screen with slight horizontal scrolling; a round lasts 2 to 3
minutes.

**Gameplay:**

- The player is a child carrying a glass jar (16×16, 4 sprites), who walks left and right and
  jumps.
- Fireflies fly out of the grass; touching one puts it in the jar. Each is 8×8 or 16×8 (1 to 2
  sprites), flies along one of a few heights, and gathers in swarms.
- The fuller the jar, the brighter it glows and the wider the area it lights (done with palette
  swaps).
- Hazard: moths knock fireflies out of the jar; a hit lets a swarm out.
- The night has three parts (dusk, deep night, before dawn), each with more fireflies than the
  last. The last part is the "firefly outbreak", with dozens on screen at once.
- Score = the number collected; when time runs out the round is scored, and the high score is
  kept.

**Why this design:** the screen gets more crowded as play goes on, so the limits appear naturally,
and right at the busiest moments:

| Moment in the game                              | Limit that appears                                                                 |
| ----------------------------------------------- | ---------------------------------------------------------------------------------- |
| Fireflies swarm at the same height              | L1 8 per line: some cannot be seen                                                 |
| The outbreak                                    | L2 flicker, L3 OAM runs out, L4 slowdown                                           |
| A moth hits, and a swarm of fireflies flies out | L4 a sudden frame drop (the common "slows down in explosions" on the real console) |
| The screen scrolls, the score bar stays still   | L5 scroll split                                                                    |
| Collect sounds in quick succession              | L7 sound effects replace each other                                                |

On the real console, slowdown actually makes a game easier, and the same holds here; the panel
marks it, and players can compare the difficulty with slowdown on and off for themselves.

## Limits to show

Each item on the hardware panel has a switch between "as hardware" (the default) and "unlimited",
with live numbers beside it.

| #   | Limit                        | Hardware behaviour                                                                     | Engine features used                                            | Seen on the panel                                                    |
| --- | ---------------------------- | -------------------------------------------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------- |
| L1  | 8 sprites per line           | the 9th and later are not drawn                                                        | `NesConsole.spriteLimit`, `spritesPerLine`, `SPRITE_LINE_LIMIT` | a bar chart beside the screen: sprites per line, red above 8         |
| L2  | OAM rotation (flicker)       | the game changes the OAM order each frame, so the dropped sprites take turns to appear | `buildOam`'s `reverse`, or the game's own rotating start        | off: the same few vanish; on: all of them flicker in turn            |
| L3  | 64 OAM entries in all        | the 65th and later do not fit                                                          | `SpriteList` (`dropped`), `buildOam`'s `capacity`               | how many are used and how many dropped this frame                    |
| L4  | CPU overload slowdown        | when the main loop cannot finish, a frame is dropped and the game slows down           | `CycleBudget`, `estimateWorkload`                               | a per-frame cycles bar (threshold 29780), lag frame count, logic fps |
| L5  | Score bar and scroll split   | while the screen scrolls, the score bar is held in place by a split                    | `VirtualPpu` scroll splits, `sprite0Hit`                        | split off: the score bar scrolls away                                |
| L6  | Palettes and attributes      | one palette per 16×16, each 3 colours plus transparent                                 | `TileLayer` attributes, the render2d `STYLE_NES_STRICT` reports | an overlaid 16×16 grid                                               |
| L7  | Sound effects take a channel | only one sound effect at a time, and it covers one music channel                       | `SoundArbiter`, `VirtualApu`                                    | channel state: accepted, rejected, replaced                          |

L1 to L4 are the focus of the first version. L5 to L7 come in later phases.

Not done: the sprite overflow flag, changes in the middle of a line (mid-scanline), emphasis /
greyscale. `PpuRenderer` does not emulate them in the first place; the reasons are at the top of
`PpuRenderer.ts`.

## Determinism

It runs with `GameHarness`, like the other games:

- Toggling a panel switch is input (a host command in `FrameInput`) and is written to the tape. On
  replay it toggles on the same frame, with the same result.
- Only L4 affects game logic (lag frames run no logic), so the lag state lives in the sim state.
  L1, L2, L3, L5 and L6 only affect the picture, and live in present.
- `CycleBudget` is a class with private fields and cannot go into a snapshot directly; see point 1
  under "To decide".
- Randomness uses only core's seeded generators; `DETERMINISM_RULES` checks as usual.
- The panel has a Verify button: it replays this round's tape from the start and compares the hash
  of every frame.
- Golden tape: one tape of a bot playing a whole round, in `test/golden/` like the other games.

## File layout

As it is a game, it lives under `games/` like the other three games (for the folder name see point
3 under "To decide"; `firefly-night` is used below for now):

```
games/firefly-night/
  index.html, build.mjs, tsconfig.json
  src/content/   art (text pictures), palettes, level pacing, cost table (plain data, no imports)
  src/sim/       state, step: player, fireflies, moths, scoring, workload estimate, lag
  src/present/   console setup, OAM assembly (L1–L3), split (L5), sound effects
  src/host/      page, input, hardware panel, bar charts, Verify
  test/          rules, determinism, L1–L4, golden
```

The ESLint layer rules get a copy, as for the other games. Each file aims for under 500 lines, each
function under 60.

Also to add: `build:firefly` / `golden:firefly` in `package.json`, the list in
`tests/run.mjs --games`, the README games table, and the bot recording in `scripts/demo-media.mjs`.

## Phases

Each phase ends with a playable version.

### P0: a playable core

- Folder, tsconfig, build, ESLint layer rules.
- Player, fireflies, collecting, scoring, timer, results screen. The limits are as on the hardware
  (`spriteLimit = true`), but there is no panel yet.
- Tests: rule tests; replaying the same tape twice gives the same hash.

Done when: `npm run build:firefly` produces an HTML page that can be played from the start to the
results; `npm run check:fast` passes.

### P1: busier, with the sprite limit panel (L1, L2, L3)

- The three parts of the night, the outbreak, moths.
- OAM rotation flicker.
- Hardware panel: three switches, a bar chart of sprites per line, OAM usage.
- Tests: with a swarm at one height, only 8 are drawn with the limit on; with rotation on, the
  dropped sprites differ on two consecutive frames.

### P2: slowdown (L4)

- The cost table lives in `src/content`, tuned so the outbreak and "a swarm knocked out" clearly
  slow down, and ordinary play does not. This is this game's own setting, and does not stand for
  the cost of any real game.
- Panel: a per-frame cycles bar and threshold line, total lag frames, logic fps over the last
  second, a slowdown switch.
- Tests: lag frames appear during the outbreak and replay the same; with it off there is not a
  single lag frame.

### P3: score bar and scrolling (L5), sound (L7)

- The field is a little wider than the screen and scrolls with the player; the score bar is held by
  a split.
- Music and sound effects; `SoundArbiter` decides who gets to play; the panel shows the result.

### P4: palettes (L6) and polish

- The palette effect for the jar's brightness, an attribute grid overlay.
- Title screen, high score, difficulty tuning.
- Golden tape and bot.

### P5: release

- README: games table, an animation, a passage on "which limits are emulated and which are not".
- Update `docs/media/`; a GitHub Pages or itch.io page.

## What does not change

- lumen-spire's `spriteLimit = false` stays: changing it would change its picture and golden tape.
- `PpuRenderer` / `SnesRenderer` stay as they are.
- The engine changes only if point 1 under "To decide" chooses to add an API, and then by the API
  process in CLAUDE.md (`npm run api`, CHANGELOG).

## To decide

1. **Snapshots of `CycleBudget`**:
   - (a) Add a plain-data state in core (for example `budget.state()` and
     `CycleBudget.from(state)`). A small API change, which other games can use later too.
     **Recommended**.
   - (b) The game writes its own lag logic with a few number fields, leaving the engine alone, but
     then it does not show the engine's `CycleBudget` at all.
2. **How L2 rotates**: `buildOam`'s odd/even reversal (simple, a two-frame cycle), or a new start
   each frame (flickers more evenly)? Recommended: offer both on the panel.
3. **Game name and folder**: working title "Firefly Night" / `firefly-night`.
4. **Whether to make an SNES version too** (32 sprites, 34 slivers per line)? Recommended: decide
   after the NES version is live.
