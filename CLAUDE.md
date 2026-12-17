# CLAUDE.md

Guidance for Claude Code in this repository. README.md describes the engine for users;
this file covers how to work on it.

## What this is

ROSIE: a deterministic browser game engine (TypeScript, ES modules, Node >= 20). A game is
a pure step function plus a presenter that writes to an output: a virtual NES or SNES, or a
free 2D `Stage` (render2d). The engine records each frame's input and can prove a session
replays identically. Keep it readable and well tested.

## Layout

- `packages/core`: the game loop, input, replay, snapshots and determinism helpers. Entry
  points: `index`, `retro`, `world2d` (collision, platform bodies and camera),
  `lint`. Imports no other package.
- `packages/render2d`: the modern 2D renderer. `Stage` takes the drawing calls,
  `StyleChecker` applies the optional style rules (`Style.ts`), `SoftwareRenderer` and
  `StageGl` draw a `StageFrame` (the backend contract, `StageFrame.ts`). The drawing options
  and their checks are in `StageOptions.ts`. Knows no console.
- `packages/nes`, `packages/snes`: the virtual consoles and their own renderers
  (`PpuRenderer`, `SnesRenderer`, the default and the reference). Their render2d side
  (`drawNesTo`, `useNesRender2d`, `stageToNes`, the `STYLE_NES*` / `STYLE_SNES*` presets,
  `NES_COLORS`) lives only in the `./render2d` entry point, so games on the console
  renderers do not bundle render2d.
- `packages/quad`: a 32-bit console that draws with quads
  (`QuadProcessor`) over background planes (`PlaneUnit`), and poly scenes with them
  (`QuadRenderer`), as one output with snapshots (`QuadConsole`); its sound unit (`QuadSound`)
  lives only in the `./audio` entry point. Depends on core and poly. Plan: `docs/PLAN-quad.md`; demo: `demos/saffron-run`.
- `packages/web`: browser host helpers; depends on core only.
- `games/`: lumen-spire (NES), saltwind-saga (SNES), glowmoth-hollow (render2d with
  `STYLE_NES_LOOSE`), firefly-night (NES with its limits on: the NES limits demo). Each
  has `src/content` (data, no imports), `src/sim` (rules), then `src/present`, then
  `src/host`. ESLint enforces that order.
- `tests/synthetic`: engine tests. They use synthetic data only, never game data.
  `api/*.api.md` holds the generated API reports. `docs/PLAN-*.md` are the design plans.
- `examples/hello-stage.mjs`: the game shown in the README; keep the README excerpt in step
  with it. `scripts/demo-media.mjs` renders `docs/media/` from the games' bots and tapes;
  run it after a change that alters how the games look.

Layers: core → render2d → nes/snes, and core → poly → quad. render2d never imports a
console, and poly never imports quad.
`tests/synthetic/clean-source.test.mjs` checks the allowed imports, that every source
file is reachable from an entry point, and that nothing the nes/snes main entry reaches
imports render2d. A new entry point goes in the package's `package.json` `exports`, in
`entries` in that test, and in `ENTRIES` in `scripts/api-report.mjs`.

## Commands

```sh
npm run check:fast # lint + tests without the golden tapes + API + prettier (~15 s): while working
npm run check      # the same with the golden tapes (~35 s): once, before committing
npm test           # tsc -b, every suite in parallel (tests/run.mjs --games), API check
node tests/synthetic/<name>.test.mjs   # one suite (after tsc -b): the quickest loop
npm run api        # regenerate api/*.api.md after a deliberate API change
npm run test:browsers # golden tapes in Chromium, Firefox, WebKit (Playwright; ~2.5 min)
npm run coverage   # c8: lines 95, branches 90, functions 90 (currently ~99 / ~96)
npm run format     # prettier
npm run build:game / build:saltwind / build:glowmoth / build:firefly   # esbuild bundles into dist-web/
npm run golden:game / golden:saltwind / golden:glowmoth / golden:firefly # re-record golden tapes
npm run media      # re-render the README screenshots and animations (docs/media)
npm run site       # the GitHub Pages site into dist-site/ (deployed by .github/workflows/pages.yml)
node examples/hello-stage.mjs   # the README's smallest game (after tsc -b)
```

Tests are plain Node scripts using `node:assert/strict`, with no test framework. Each
suite prints a `PASS` line or a check count. Tests import the built `dist/`, so run
`tsc -b` first (`npm test` does). `tests/run.mjs` runs suites in parallel, golden ones
first (`--games` adds the games' suites, `--fast` leaves out the golden ones, `--jobs N`).

Keep the loop short: while working run the suites the change touches, or
`npm run check:fast`; run `npm run check` once before a commit, not after every step.
The golden suites take most of the time (lumen-spire about 22 s, saltwind 18 s).

## Rules

- **Determinism:** sim code uses no `Math.random`, clocks or I/O, and none of the Math
  functions engines may approximate differently (`Math.sin` ... `Math.pow`, `Math.log2`,
  `**`). `DETERMINISM_RULES` in `@rosie-engine/core/lint` flags them. Use the seeded
  generators and `fixedSin` / `fixedCos` / `fixedAtan2` / `isqrt`.
- **Keep the old renderers.** `PpuRenderer` / `SnesRenderer` stay the default and the
  reference. The render2d translations must match them pixel for pixel (random-state
  tests in `render2d-nes` / `render2d-snes`, and the golden tapes in
  `games/*/test/golden/golden-render2d.test.mjs`).
- **The STRICT guarantee:** a frame for which none of `STYLE_NES_STRICT`'s check-only rules
  (`tileCount`, `onePalette`, `paletteRanges`, `scrollPlane`, `clip`) reports converts with
  `stageToNes`, and `PpuRenderer` draws the same pixels (`stage-to-nes.test.mjs`). A new
  style rule or render2d feature must keep this true.
- **API changes:** run `npm run api`, add a new module's name to the `EXPERIMENTAL` list in
  `scripts/api-report.mjs`, and add a CHANGELOG "Unreleased" entry.
  Update the README's package table, the package's page in `docs/packages/` and
  `docs/PLAN-render2d.md` when behaviour changes. New suites go in the table in `CONTRIBUTING.md`.
- **Golden tapes** change only after a deliberate behaviour change. Re-record them from a
  known-good build and say why in the commit.
- **Bundle size:** check that `build:game` / `build:saltwind` stay near 95.5 / 173 KB when
  you touch console imports.
- No game code or ROM-style address comments (`$C0D7`) in `packages/`.
- Packages are `private` until the maintainer decides to publish them to npm; never publish
  without that decision. How it is done: "Publishing to npm" in `CONTRIBUTING.md`.
- **Code length** (lines as written, comments included; `src/content/` data files and tests
  are exempt):
  - A function or method: aim for 60 lines at most, never over 100. Split long ones into
    named helpers by step (check, walk, write), not into arbitrary pieces.
  - A source file: aim for 500 lines at most, never over 800. Past that, split by
    responsibility, the way `Stage.ts` became `Stage`, `StyleChecker`, `SoftwareRenderer`,
    `StageFrame` and `StageOptions`.
  - ESLint enforces the hard limits (`max-lines-per-function` 100, `max-lines` 800) in
    `npm run check`, with no exceptions: never raise a limit, add a per-file override or
    use `eslint-disable` to fit code. Splitting must leave pixel and golden tests
    unchanged; in hot loops, split per row or per span, never per pixel.

## Style

- Code, comments, docs and commit messages in English.
- Comments say what a thing is or does, in short plain sentences. Each module starts with
  a header comment describing it.
- Prettier formats everything; keep the existing naming (short local names in hot loops,
  descriptive names in APIs).
- Commits: an imperative summary prefixed with the area (`render2d: ...`, `nes, snes:
...`), a body that says why, and the trailer
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Use the repo-local git
  identity (`tanghen2003`), never another address. Work on a branch, not `main`.
