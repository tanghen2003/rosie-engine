# Lantern Duel

An original 3D fighting demo in the style of the 32-bit consoles, built on
`@rosie-engine/poly`. You are Kesh, a broad lamplighter; the CPU plays Vora. Best of three
rounds in a lantern-lit courtyard at night.

| Being played                                                                                   | A fireball and a hit spark                                                                                 | K.O.                                                                                 |
| ---------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| <img src="../../docs/media/lantern-duel-play.png" alt="Lantern Duel being played" width="256"> | <img src="../../docs/media/lantern-duel-1.png" alt="Lantern Duel: a fireball and a hit spark" width="256"> | <img src="../../docs/media/lantern-duel-2.png" alt="Lantern Duel: K.O." width="256"> |

What it shows:

- **Keyframed figures.** Each fighter is lit cylinders and spheres with smooth corner
  normals, hung from named joints. Poses are data; poly's `AnimationClip` plays them from
  the fighter's move frame, so the picture follows the state exactly on a replay.
- **Fighting rules as frame data.** Startup, active and recovery frames, hit boxes,
  high, low and mid attacks, blocking, hit and block stun, chip damage, a pushbox, and a
  special read from a stick motion (down, down-forward, forward + Punch).
- **A CPU from the seeded generator.** It picks plans by distance from a random number
  kept in the state, so a match replays exactly.
- **The era's effects:** blob shadows subtracted from the floor, semi-transparent shots
  with an added glow, and hit sparks added to the picture.

```sh
npm run build:lantern   # → demos/lantern-duel/dist-web/index.html (one self-contained page)
node demos/lantern-duel/test/replay.test.mjs   # after tsc -b
```

Controls: arrows or WASD to walk, jump (up) and crouch (down); Z or J to punch (low when
crouching); X or K to kick (a sweep when crouching, a jump kick in the air); hold away to
block (crouch to block a sweep, stand to block a jump kick); ↓ ↘ → + Z throws a fireball;
Enter = Start. A gamepad works too: X / Y punch, A / B kick.

## Layout

```
src/content/   data only: the two fighters, the moves and their frame data, poses,
               textures drawn in code, the numbers that tune play
src/sim/       rules: controls and movement, hits and blocking, shots, the CPU, the
               seeded generator, rounds and the match
src/present/   state → poly: the court, the posed figures, shadows, shots and sparks,
               the health bars, portraits and texts
src/host/      the browser page: input, replay and the determinism check
test/          a bot that plays a whole match; fighting rules; replays checked against
               recorded state and picture hashes
```

The demo is plain JavaScript (checked with `// @ts-check`) on the built packages. The plan
is `docs/PLAN-lantern-duel.md` (in Traditional Chinese).
