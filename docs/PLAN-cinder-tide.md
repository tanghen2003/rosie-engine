# PLAN: Cinder Tide (a 32-bit style 2D side-scrolling shooter demo)

## Purpose

An original side-scrolling shooter built with the 2D features of `@rosie-engine/poly`. It shows
what the 32-bit generation could do in 2D that 8/16-bit could not. The player flies the glider
"Wren" against a mechanical fleet over a salt sea at sunset. One stage lasts about two minutes:
waves of small enemies, the mid-boss Spindle (a spinning wheel), and the boss Tidewarden (a domed
mech with two gun arms that can be shot off). It has a title, score, lives, bombs, weapon levels,
a continue countdown, Game Over and a stage-clear results screen. The screen is 320x240, BGR555.
Like Harbor Night it is a plain JS (`// @ts-check`) demo, not a package.

## Controls

| Key                  | Action                                   |
| -------------------- | ---------------------------------------- |
| Arrow keys / WASD    | Move (eight directions)                  |
| Z / Space / J (hold) | Rapid fire                               |
| X / K                | Bomb: clears bullets, full-screen damage |
| Enter                | Start, continue                          |

Gamepad: D-pad moves, A/X fire, B bomb, Start. A P capsule raises the weapon (four levels; level
four adds a piercing beam), a B capsule adds a bomb (at most 5).

## Poly features used

- No per-line sprite limit: hundreds of bullets, shots and explosions as `sprite` at once.
- 256-colour textures: the bosses, the distant mesas and the sea (`polyTexture` turns into 8-bit
  past 15 colours); small sprites use 16 colours.
- Per-line scrolling: each line of the mesas has its own offset (heat haze); each line of the sea
  moves faster with depth and adds ripples (`v`/`h: 1` on `sprite`, and `u` wrapping).
- Translucency: clouds and the upper mist use `blend`, the horizon mist band uses `quarter`;
  shots, explosions, lasers, the sun and the sea glint use `add`; shadows use `subtract` (a
  single-colour translucent texture of the same shape).
- Rotation and scaling: Spindle, the Tidewarden body and gun arms, the player ship's tilt and the
  growing explosions are all textured quads made of two `triangle`s; `texture-shaded` makes the
  white flash on hit and the explosion fade-out.
- A gouraud sky gradient that turns from sunset to dusk as the stage goes on.
- `fb.dim()` for fades and the pause screen, a full-screen `add` for flashes; `PixelFont` shows
  text.

## Architecture

```
demos/cinder-tide/
  src/content/  tuning (numbers), stage (wave script), sprites (hand-drawn pixel art), painted (256-colour art drawn by code)
  src/sim/      state, pad, player, foes, bosses, fire (bullets and explosions), collide, step (phases)
  src/present/  art (builds textures), draw (rotated quads, blended rectangles, gradients), backdrop, actors, hud, present
  src/host/     main.mjs (ReplaySession, keyboard and gamepad, replay and verify buttons)
  src/game.mjs  core GameModule
  test/         bot.mjs, replay.test.mjs, rules.test.mjs, expected.json
```

- All state is integers (positions in 1/16 pixel); random numbers come from core's `nextRandom`
  (xorshift32, kept in the state); the sim uses only `fixedSin`,
  `fixedAtan2` and `fixedVector`.
- Rotated and scaled sprites use poly's `transformSprite`; a shadow is the same sprite drawn as a
  single colour with `fill`, squashed to half height and mixed into the sea with `'subtract'`; on a
  hit the whole sprite becomes a white silhouette.
- The stage clock stops when a boss appears, and runs again once the boss is beaten or leaves on
  a timeout.
- Each frame the bot tries nine directions on a copy of the state (hold for a while, then rest),
  drops the directions that lose the ship, and prefers lining up with a target and keeping away
  from bullets; when every direction gets hit, it drops a bomb.

## Status

- Done: the full stage, two bosses, items, bombs, continues, results, the browser version
  (`node demos/cinder-tide/build.mjs`).
- Tests: `rules.test.mjs` (collision, damage, weapon levels, item caps, bombs, continues, bosses,
  lasers, the stage-clear bonus); `replay.test.mjs` (the bot clears the stage with no continue in
  about 6,800 frames, the state and frame hash chains are checked against `expected.json`, and a
  replay of the recorded input is compared).
- To do: sound; registering the build script at the root.
