# Moonlit Gallery

A walk-through museum of the limits of 32-bit era 3D, built on `@rosie-engine/poly`. Each
of its nine bays is one exhibit: walk in, switch the exhibit's mode, or split the screen to
see two modes side by side.

| Walking in                                                                                                                  | No depth buffer                                                                                                                            | Semi-transparency                                                                                                     | Render targets                                                                                                                            |
| --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| <img src="../../docs/media/moonlit-gallery-play.png" alt="Moonlit Gallery: walking through the first exhibits" width="200"> | <img src="../../docs/media/moonlit-gallery-1.png" alt="Moonlit Gallery: no depth buffer, crossed slabs drawn in bucket order" width="200"> | <img src="../../docs/media/moonlit-gallery-2.png" alt="Moonlit Gallery: the four semi-transparent mixes" width="200"> | <img src="../../docs/media/moonlit-gallery-3.png" alt="Moonlit Gallery: a monitor and a mirror drawn through render targets" width="200"> |

The exhibits, west to east:

1. **Affine textures**: textures that swim without perspective correction, and faces
   subdivided to hide it.
2. **Vertex snapping**: corners on whole pixels (the wobble) against half pixels.
3. **No depth buffer**: crossed slabs drawn in ordering-table order, with tables of three
   sizes.
4. **Near plane**: faces that reach behind the camera dropped, clipped or subdivided.
5. **15-bit color**: gouraud shading with dither on and off.
6. **Semi-transparency**: the four ways to mix a face with the picture, and how the
   result depends on which face is drawn last.
7. **Texture color depth**: one painting as 16-color, 256-color and direct-color textures,
   and a texture window.
8. **Lighting and fog**: flat and gouraud light with one or three lights, and fog that
   darkens or mixes.
9. **Render targets**: a second camera drawn into a texture for a monitor and a mirror, at
   two sizes.

Every exhibit is also drawn through poly's GPU console (`@rosie-engine/poly/console`,
pictures and textures in video memory), and the tests check that it gives the same pixels
as the direct path.

```sh
npm run build:moonlit   # → demos/moonlit-gallery/dist-web/index.html (one self-contained page)
node demos/moonlit-gallery/test/replay.test.mjs   # after tsc -b
```

Controls: arrows or WASD to walk and turn, Q and E to step sideways, R and F to look up
and down; Space or M for the next mode, X or V for split view; Enter or N for the next
exhibit, Backspace or P for the previous one. A gamepad works too: A mode, X split, Start
and Select change exhibit, the shoulders step sideways.

## Layout

```
src/content/   data only: the floor plan, the nine exhibits and their modes, textures
               drawn in code, the numbers for walking
src/sim/       rules: the free camera, walls, which bay is current, the exhibit buttons
src/present/   state → poly: the hall, the exhibits (rooms-a, -b, -c), each view and the
               half-pixel path, the panel over the picture
src/host/      the browser page: input, the exhibit list, replay and the determinism check
test/          a bot that tours every exhibit and mode; rules; replays checked against
               recorded hashes, also through the GPU console
```

The demo is plain JavaScript (checked with `// @ts-check`) on the built packages. The plan
is `docs/PLAN-moonlit-gallery.md` (in Traditional Chinese).
