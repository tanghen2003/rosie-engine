# Showing console pictures with the GPU

An experiment: can the GPU show the consoles' finished pictures faster than a 2D canvas?
The consoles keep drawing in software; only the last step moves to WebGL2: uploading the
picture and, for poly, turning its 15-bit colors into RGBA in a shader.

The page shows each source both ways (`ConsoleCanvas` on a 2D canvas, `GpuPicture` with
WebGL2), checks every pixel, then times them. The sources are Era Rift's room as NES, SNES
and 32-bit 3D, and a 320 x 240 picture of noise.

The answer is in [RESULTS.md](RESULTS.md): no pixel differs in Chromium, Firefox and
WebKit; poly saves about 1 to 1.4 ms a frame on a slowed CPU (the conversion loop), and the
NES and SNES gain nothing that stands out.

```sh
npm run build:gpu-present          # → demos/gpu-present/dist-web/index.html
node demos/gpu-present/measure.mjs # the pixel check in each browser, timing in Chromium (Playwright)
```

`measure.mjs --browser NAME` runs one browser only (chromium, firefox or webkit).
