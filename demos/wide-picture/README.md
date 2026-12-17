# Wide picture

A side-scrolling scene on a virtual NES whose picture can be bigger than the console's
256 x 240: up to 640 x 360. The pixels stay the same size; a bigger picture just sees
further across and up. Steer a red-hooded wanderer, climb crate towers and collect gems.

What it shows:

- **`NesConsole` at any size** between the NES picture and `PPU_MAX_WIDTH` x
  `PPU_MAX_HEIGHT`, switched while it runs: NES 256, fit to the window, or width and height
  sliders. A dashed box marks what the NES's own picture would show.
- **Streaming the scroll plane.** The level is taller than 240 lines, so the camera
  follows the wanderer up and down too, and 16-pixel columns are streamed into the scroll
  plane as the camera moves (1024 pixels wide past a 432-pixel picture).

```sh
npm run build:wide-demo   # → demos/wide-picture/dist-web/index.html (one self-contained page)
```

Controls: arrow keys to move, Space, Z or Up to jump. On a touch screen, buttons below the
picture do the same.

The whole demo is one TypeScript file, `src/main.ts`. Wide pictures are tested in the
engine's suites (`nes-wide`, `snes-wide`, `big-picture`).
