# Showing console pictures with the GPU: results

The consoles keep drawing in software. Only the last step moves to WebGL2: uploading the
picture and, for poly, turning its 15-bit colors into RGBA in a shader.

Date: 2026-12-15. Apple M1 Pro, Chromium 160 with the real GPU (ANGLE Metal).

## Pixels

No pixel differs from the software picture in Chromium, Firefox 162 and WebKit 27.2: all
65,536 values of a 15-bit color word, and 300 frames each of NES, SNES, poly and noise.

## Main-thread time with the CPU slowed 6 times

Mean ms per frame over 300 frames, lowest and highest of three runs. "Render" is
`output.render()`: for NES and SNES that is all of their drawing, for poly only the
conversion to RGBA (its drawing happens in `present`, which is not timed here).

| Picture            | Render, 2D canvas | Render, GPU | Total, 2D canvas | Total, GPU  |
| ------------------ | ----------------- | ----------- | ---------------- | ----------- |
| NES 256x240        | 1.3–1.4           | 1.3         | 1.5–1.6          | 1.4–1.5     |
| SNES 256x224       | 10.1–10.6         | 10.1–10.5   | 10.3–10.8        | 10.3–10.7   |
| poly 256x224       | 0.9–1.1           | 0           | 1.1–1.3          | 0.14–0.19   |
| poly 320x240 noise | 1.3               | 0           | 1.5–1.6          | 0.13–0.19   |

- poly saves about 1.0 ms (256x224) to 1.4 ms (320x240): the conversion loop.
- NES and SNES gain nothing that stands out from the noise. Their renderers write RGBA as
  they draw, and `putImageData` was already cheap.
- The SNES cost is `SnesRenderer` itself, about 10 ms for a simple room. It was made faster
  after this run because of it: the same room then took about 4.9 ms (one run).

Not measured: real phones, and the GPU's own work after the calls.

Again: `npm run build:gpu-present`, then `node demos/gpu-present/measure.mjs`.
