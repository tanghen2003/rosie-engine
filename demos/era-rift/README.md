# Era Rift

One game drawn by three consoles at once: a virtual NES, a virtual SNES and 32-bit style
3D (`@rosie-engine/poly`), put together on a render2d `Stage`. A rift you can move splits
the picture, with one era on each side, or the eras are mixed in one picture, each drawing
some of the parts. A prototype.

What it shows:

- **One state, three presenters.** The rules know no era: each era is told where the
  player stands, in which pose, and where the foe is, and only chooses how to draw it.
  Moving the rift never changes a jump or a hit, and the tests check that.
- **Each era within its own limits.** The NES draws 8 x 8 tiles with 3 colors and a
  backdrop per tile or sprite; the SNES uses 15 colors a sprite, shaded blocks and an
  evening sky that changes color every few lines through HDMA; the 3D era builds the room
  as boxes, the player as a jointed figure and the foe as a ball with an eye.
- **Pictures that line up.** The 3D camera looks at the room from where one room pixel on
  the blocks' front is exactly one picture pixel, so the 3D picture meets the 2D ones
  along the rift.

```sh
npm run build:rift   # → demos/era-rift/dist-web/index.html (one self-contained page)
node demos/era-rift/test/eras.test.mjs   # after tsc -b
```

Controls: ← → to walk, Space to jump, Q and E to move the rift, M to switch between the
rift and the mixed eras. On a touch screen, buttons below the picture do the same.

## Layout

```
src/content/   data only: the room, the shared drawings as material letters, which era
               draws which part when mixed
src/sim/       rules: walking, jumping, the foe, the rift's position
src/present/   state → three consoles: what every era is told, the NES, SNES and 3D
               presenters, and the picture put together on a Stage
src/host/      the browser page: input and the replay check
test/          the eras agree on where everything is; the rift shows each era's own
               pixels; rules; a recorded session replays
```

The demo is plain JavaScript (checked with `// @ts-check`) on the built packages.
