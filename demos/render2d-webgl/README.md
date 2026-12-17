# render2d: software and WebGL compared

A test page for render2d's optional WebGL2 backend, `StageGl`. Each scene is drawn twice
from the same `Stage` commands: by the software renderer (exact, the same in every engine)
and by `StageGl`. The page compares the two pictures pixel by pixel, then times both at
1280 x 720. The results also go to `window.__results`, for scripts.

Golden tests always use the software picture; WebGL is for speed. The two can differ
slightly (blends by one level, rotated edges); `docs/packages/render2d.md` says where.

```sh
npx tsc -b
node demos/render2d-webgl/build.mjs   # → demos/render2d-webgl/dist-web/index.html
```

Open the page in a browser with WebGL2. The whole page is `main.mjs`.
