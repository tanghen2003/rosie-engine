# Lantern Duel plan

## Scope

`demos/lantern-duel/`: an original 32-bit style 3D fighting demo built with the experimental
`@rosie-engine/poly`. The player controls KESH (a burly lamplighter in an amber vest and a red
sash). The opponent is VORA, played by the CPU (a ferry pilot in a teal long coat with a white
braid). Best of three, 60 seconds a round, health bars, KO, round and match result screens, a
title screen. The characters and moves are all original and copy no existing fighting game.

## Controls

| Key               | Action                                                  |
| ----------------- | ------------------------------------------------------- |
| Enter             | Start                                                   |
| Arrow keys / WASD | Walk forward and back, jump up, crouch down             |
| Z / J             | Punch (a low punch when crouching)                      |
| X / K             | Kick (a sweep when crouching, a jump kick in the air)   |
| Hold back         | Block; block a sweep crouching and a jump kick standing |
| ↓ ↘ → + punch     | Throw a projectile (only one at a time)                 |

Gamepad: X / Y punch, A / B kick.

## Poly features used

- `Scene.lights` with three directional lights (a warm key light, a cool rim light, a low warm
  bounce light) + ambient light.
- Corner normals (smooth lighting) from `cylinderGeometry` / `sphereGeometry`; the boots use
  `computeVertexNormals`.
- Joints are named `Group`s. `AnimationClip` applies the pose from the move frame in the state
  (idle, walk, punch, kick, lowPunch, sweep, airKick, special, block, hit, KO, win and more).
  Facing left, the whole character is mirrored with `scale.x = -ONE`.
- The floor and walls are textured checkerboards, with fog `mode: 'mix'`; the renderer uses `near: 'clip'`.
- The glow and spark textures use `semiTexture` so every texel blends. The lanterns, the
  projectile's glow and the sparks set `fog: false` so the fog does not darken them.
- Shadows are a ground mesh of `discGeometry` blended with `'subtract'`. Hit sparks are `'add'`
  `Billboard`s. The projectile is a `'blend'` billboard with semi-transparent texels
  (`polyTexture(..., { semi })`) plus an `'add'` glow; the lantern glow is also `'add'`.
- HUD: `fb.rect` health bars (with a red part that drains late), `PixelFont` text, `sprite`
  portraits, `fb.dim()` for the title and result screens.
- The camera aims at the midpoint between the two fighters and moves in and out with the
  distance between them (`Camera.orbit`).

## Architecture

- `src/content`: plain data. `tuning` (numbers), `moves` (each move's startup/active/recovery,
  hitboxes, damage, stun, high, mid or low), `fighters` (build and colours), `poses` (poses and
  animation clips), `textures` (generated textures).
- `src/sim`: the rules, deterministic (integers only, no random numbers or clocks). `state` (the
  whole state), `fighter` (commands to moves, movement, jumping, command input detection, push
  boxes), `combat` (hitboxes and hurtboxes, blocking, damage, knockback, projectiles, sparks),
  `cpu` (picks a plan from the distance and the core `randomBelow` seeded random numbers kept
  in the state; it blocks and counters), `step` (title → intro → fight → round end → result).
- `src/present`: builds the scene once. Each frame it poses the fighters from the state, moves
  the effects, aims the camera and draws. It never writes to the state.
- `src/host/main.mjs`: the browser side (keyboard, gamepad, replay and determinism check
  buttons). `build.mjs` bundles it into a single `dist-web/index.html` (about 70 kB).
- `test/bot.mjs`: a 1P bot (it uses the real ↓↘→ + punch command). `test/replay.test.mjs`
  plays a full match, compares the state and picture hash chains with `expected.json`, and
  replays the recorded input to check they match. `test/rules.test.mjs`: 44 rule checks.

## Status

- Playable: the full match flow, seven attacks, blocking (high and low), projectiles, pushing
  and knockback transfer at the wall, hitstop.
- Tests: `replay.test.mjs` and `rules.test.mjs` pass. About 3 ms a frame on Node (the
  full-screen textured floor and walls take the most time).
- Not done yet: sound, two-player matches, character select, throws, a combo counter.
