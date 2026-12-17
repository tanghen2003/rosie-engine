# Changelog

All packages share a version number. 0.x releases may break the API in minor versions;
breaking changes are listed under **Breaking**.

## Unreleased

## 0.18.1

The first release on npm: every package is published as `@rosie-engine/<name>`, with a
README for its npm page. No API or behaviour changes: the API reports and the games' golden
tapes are the same as in 0.18.0. Also a site where every game and demo can be played, and
the design plans in English.

**Added**

- poly and quad can be installed from GitHub by tag, like core, render2d and nes
  (`poly-v0.18.0`, `quad-v0.18.0`). `scripts/release-git-tags.mjs` keeps the tags a release
  already has and makes the missing ones.
- A site where every game and demo can be played in the browser, for GitHub Pages
  (https://tanghen2003.github.io/rosie-engine/). `npm run site` builds it into `dist-site/`;
  `.github/workflows/pages.yml` publishes it on each push to main.
  Each page links back to the site's front page. CI builds every page, so a demo that no
  longer builds fails the check before it reaches the site.
- The packages are on npm. None is marked `private` any more; every package has a README,
  keywords and links to the repository. `.github/workflows/publish.yml` publishes later
  versions by hand, with trusted publishing and provenance. `CONTRIBUTING.md` says how.

**Fixed**

- The render2d WebGL comparison page (`demos/render2d-webgl`) builds again: it imported the
  NES and SNES style presets from render2d, where they have not been since they moved to
  the consoles' `/render2d` entries.

**Docs**

- Every demo has a README.
- `docs/README.md` lists the package pages and says what each design plan covers.
  The README shows the 32-bit demos as stills, about 10 MB lighter; each demo's README keeps
  them in motion.
- The design plans (`docs/PLAN-*.md`) are in English.
- The README is shorter. Each package's reference moved to `docs/packages/<name>.md`; the
  repository layout, the layering rules and the test suites moved to `CONTRIBUTING.md`.

## 0.18.0

quad gets its sound unit, `@rosie-engine/quad/audio`: 32 slots that play samples or noise or
modulate each other (FM), songs, a reverb, and a stream for the browser that starts every
note on its own frame. Its state is in the console's snapshots, so rewinding and replays
bring the sound back. Saffron Run has music and sound effects.

Nothing is removed or renamed: games on 0.17.0 build unchanged, draw the same pixels and
keep their tapes.

**Added**

- quad: `@rosie-engine/quad/audio` (experimental), the console's sound unit: `QuadSound`, 32
  slots of samples, noise or FM with 512 KiB of sound memory; `SoundSequencer` for songs (in
  poly's `SpuSong` format); `SoundMixer`, the same samples on every engine; and
  `SoundPcmSource` for web's `PcmStreamSink`, which starts every note on its own frame.
  `QuadConsole` takes it as `sound` and keeps it in its snapshots; older snapshots still
  restore, and leave it silent.
- demos: Saffron Run has music and sound effects. Its states and pictures are unchanged.

## 0.17.0

quad: a fifth output, the 32-bit consoles that drew with quads, as a new experimental
package: whole textures stretched over four corners, scrolling and rotating background
planes, poly scenes drawn in quads, snapshots and the hardware check. Saffron Run, a desert
race, runs on it. `@rosie-engine/core/world2d` brings collision, platform bodies and camera
helpers to every output. Replay is safer: an exception in `step` or `present` no longer
spoils the record, tapes keep a game's own input fields, and snapshots no longer share
objects with the live state. `StageGl` survives a lost WebGL context, and the SNES renderer
takes little more than half the time. The games and demos are MIT, like the engine.

Nothing is removed or renamed. Two behaviours change: after an exception in `step` a session
stops until it is rewound or loaded, and `snesTileLine` refuses lines of more than 1280
pixels.

**Licence**

- The example games and the demos are now MIT too, like the engine. `LICENSE` is the plain
  MIT text and covers the whole repository.

**Fixed**

- render2d: `StageGl` survives a lost WebGL context (a GPU reset, a sleeping phone). The
  canvas used to stay blank until the page was reloaded, as the browser restores a context
  only for a page that asks. Now everything is made again and the last picture is shown
  when the context is back; `draw` does nothing meanwhile. `npm run test:browsers` checks
  this, and `StageGl`'s picture, in the three browsers. The shaders moved to their
  own module, `GlPrograms` (type `GlContext`).
- core: an exception in `step` no longer breaks a session's record. Its input used to stay
  on the tape without a frame, so Verify failed and the save could not be loaded. Now the
  input is dropped and the run stops: `GameHarness.failure` (a `StepFailure`: frame, input,
  error) is set, `advance` and `snapshot` throw, and `RealtimeDriver` and `ReplaySession`
  run no more frames until `rewindTo`, `rewind` or `loadState`. Before, play went on from
  the half-changed state. `RollbackSession` tries the frame again on the next tick, as a
  wrong prediction may have caused it. An exception during a replay ends the replay.
- core: an exception in `present` no longer loses the frame's hash or its run start / end.
  `GameHarness.advance` takes an optional `onStepped` callback, called for every frame it
  records.
- core: `encodeTape` keeps a game's own fields in `FrameInput` inputs and their edges, by
  writing format version 3. It used to drop them, so the tape replayed differently. Plain
  `FrameInput` tapes are written as before.
- core: `GameHarness.snapshot` copies the game's snapshot, so one that shares objects with
  the live state (`{ ...state }` with nested objects) no longer changes as play goes on.
  Rewind, rollback and watching the last run went back to a wrong state with such games.

**Added**

- core: `@rosie-engine/core/world2d` (experimental), collision and camera helpers for any
  output. New: `boxesOverlap`, `moveBox` (a box through solid tiles; long moves do not pass
  through walls), `boxTouchesTile`, `regionAt` and `panCamera` (rooms), and `cameraShake`,
  `startShake`, `stepShake`, `shakeOffset`. Glowmoth Hollow uses it; its tapes are unchanged.
- core/world2d: `moveBody`, `bodyBox` and `dropThrough`, a platform game's body: gravity,
  walls, landing and one-way ledges. `moveBox` takes an optional test for ledge tiles.

- quad: `@rosie-engine/quad` (experimental), the start of an output for the 32-bit consoles
  that drew with quads: `QuadProcessor` stretches whole textures over four corners, with
  half-transparency, shadows, mesh and additive gouraud, from 512 KiB of texture memory;
  `PlaneUnit` shows its picture among scroll and rotation planes, with priorities, mixing, color offsets and two windows.
  `QuadRenderer` draws poly scenes with it, one command a face (`QuadMesh`, `QuadSprite`,
  `bakeTextures`), and `floorPlane` puts a rotation plane under the same camera. `QuadConsole`
  is the output for a game, with snapshots, and `quadViolations` reports what the hardware
  could not have shown. No sound yet.
- demos: Saffron Run (`demos/saffron-run`, `npm run build:saffron`), a desert race on quad
  with a panel that switches its layers. `npm run test:browsers` also checks its bot's run.

**Changed**

- poly: the part of `PolyRenderer` that turns, culls, lights and projects faces is now its
  base class `PolyProjector`, so other renderers can use it. Pictures are unchanged.
- `GridMap` (poly) and `Camera2d` with its functions (render2d) moved to
  `@rosie-engine/core/world2d`. poly and render2d still export them, unchanged.
- snes: `SnesRenderer` draws the same pixels in about 55-60% of the time (saltwind-saga's
  median frame 2.1 → 1.2 ms in Node; a simple room 10 → 5 ms in Chrome with the CPU slowed
  six times). Tiles are decoded four pixels at a time, and color math reads a line's
  settings once. `snesTileLine` now throws a RangeError for a line of more than 1280 pixels
  (twice the widest picture).

## 0.16.0

poly: a third output, the 32-bit consoles, as a new experimental package. 3D written like
three.js with integer maths and an ordering table, the era's 2D (sprites, tile layers),
semi-transparency and the hardware check; its GPU as a virtual device with 1 MiB of video
memory (`@rosie-engine/poly/console`); its sound unit with an integer mixer, sequenced
music and the era's own SEQ, VAB and TIM data (`@rosie-engine/poly/audio`). Three demos
run on it. The consoles get closer to the hardware: the NES sprite overflow flag, colour
emphasis, line writes, CHR banks and the sound chip's waveforms; the SNES direct color,
offset-per-tile, hi-res, interlace and a DSP model that plays songs. core and web stream
sample-accurate sound (`PcmSource`, `PcmStreamSink`). A fourth sample game, Firefly
Night, shows the NES limits. `ReplaySession`, `BehaviorRecorder` and `SeededRandom` are
stable.

Nothing is removed or renamed: games on 0.15.0 build unchanged and draw the same pixels.
Their tapes and golden files are unchanged.

**Added**

- core: `PcmSource` (experimental), the contract for a console's sample-accurate sound as
  16-bit stereo PCM (seek by music frame, sound effects, muted channels, render), and
  `RasterOutput.pixelAspect?` (width / height of one pixel; absent = square).
- web: `PcmStreamSink` (experimental), an `AudioSink` that streams a `PcmSource` through
  Web Audio in chunks (`fps`, required and equal to AudioSync's; `volume`, `chunkSeconds`,
  `pauseWhenHidden`, injectable context, timers and clock; `unlock()`, `close()`,
  `volume`). It follows the music on a wall clock: a late unlock or audio-clock drift
  re-seeks the source, and seeks keep the queued chunks, so effects do not skip. `fitCanvas` sets the CSS aspect
  ratio for outputs with non-square pixels; `displaySize(output)`.
- poly hardware check (`docs/PLAN-poly-fidelity.md`, F1): `HardwareCheck` puts a
  `PolyMeter` on a `Framebuffer15` (`fb.meter`) for a frame; the rasterizer, `sprite`,
  `transformSprite`, `line`, `rect`, `dim`, the fonts and the renderer record into it, and
  `end()` reports one `PolyViolation` per broken rule of a `PolyLimits` (`resolution`,
  `primitives`, `fill`, `polygonSize`, `screenRange`, `textureSize`, `extensions`,
  `keptPicture`). Presets `POLY_LIMITS_STRICT` and `POLY_LIMITS_LOOSE`;
  `Framebuffer15.clippedArea`. Reports only: no pixel changes, and nothing is recorded
  without a meter. `scripts/poly-hardware-report.mjs` runs the demos' bots under the strict
  check. Tests: `tests/synthetic/poly-limits.test.mjs`.
- poly hardware behaviours, opt-in (F2): the `primitives`, `polygonSize` and `screenRange`
  rules take `mode: 'enforce'` (primitives past the budget are not drawn, triangles larger
  than the limit are not drawn, corners are clamped into the range), with
  `PolyMeter.allow` and `dropped`; preset `POLY_LIMITS_HARDWARE` (strict, with the size
  and range the hardware's own behaviour); `RendererOptions.quadSplit: 'fan' | 'hardware'`
  (the default `'fan'` keeps every picture).
- poly video memory layout (F3): `VramLayout` (`framebuffers`, `place`, `report`,
  `picture`, `areas`) and `packVram` place pictures, textures and color tables in 1024 x
  512 units by the era's rules, with no pixel memory; `PolyTexture.vram` holds a
  texture's place (drawing ignores it); a texture that already has one keeps it, checked
  for page crossings and overlaps. The hardware check gains a `vram` rule (in
  `POLY_LIMITS_STRICT`: two pictures up to 256 rows, one for interlaced ones, unless
  `double` says otherwise) and `PolyMeter.textures`; a `PixelFont`'s glyph sheet counts
  too. Tests:
  `tests/synthetic/poly-vram.test.mjs`.
- poly 2D (F5): `polyline` (a line strip, joints drawn once), `quad2d` (a four-cornered
  shape in any triangle mode, fan or hardware split), `Framebuffer15.rect(..., semi)` and
  `Framebuffer15.fill` (ignores the clip rectangle, like the era's GPU fill), `TileLayer2d`
  (`TILE2D_FLIP_X`, `TILE2D_FLIP_Y`, `TILE2D_INDEX`: a tile background drawn as one sprite
  per visible tile; `get` off the map is 0), and `PolyRenderer.drawAt(z, draw)` (2D
  drawing sorted in the ordering table among the faces; `clearQueue` drops a queue whose
  render was skipped). `line` keeps its pixels. Tests: `tests/synthetic/poly-2d.test.mjs`.
- poly sound (F6), new entry point `@rosie-engine/poly/audio`: `VirtualSpu` (24 voices
  playing block ADPCM samples from a 512 KiB sound memory, pitch, stereo volume, an
  envelope, a reverb send, priority voice stealing, music, `audioState()` for core's
  `AudioSync`, plain-data snapshots counted in frames), `encodeAdpcm` / `decodeAdpcm` /
  `decodeBlock` (16-byte blocks of 28 samples, five integer prediction filters, loop
  flags), `envelopeAt` (attack, decay, sustain, release as a pure function of time, linear
  or square curve), `SpuReverb` (integer combs and allpasses, lines saturated at 24 bits)
  and `SpuMixer` (735 or 882 interleaved 16-bit stereo samples a frame, integers only,
  rendered from the state alone, mixed again when the state changes within a frame
  (`VirtualSpu.changes`); nearest or linear interpolation). `load` refuses blocks with a
  shift past 12 or an unknown filter. `scripts/poly-adpcm.mjs` turns a WAV into block ADPCM.
  Tests: `tests/synthetic/poly-spu.test.mjs`.
- poly GPU console (F4), new entry point `@rosie-engine/poly/console`: `VirtualGpu` (1024 x
  512 units of video memory in `GpuVram`, read-only from outside (`units`) so every write
  is recorded, a draw area opened as a `Framebuffer15` with
  `begin` / `end`, textures read from VRAM through a decode cache (`GpuTextures`) so a
  color table written between primitives shows from the next one, the mask bit
  (`GpuMask`, `setMask`), `upload` / `write` / `read` / `fill` / `copy`, a display area,
  copy-on-write snapshots in 64 x 64 blocks), `PolyConsole` (a `RasterOutput` and
  `SnapshottableOutput` with one or two pictures; snapshots leave the pictures out unless
  `keepPictures`) and `vramPicture` (a debug view of VRAM). The drawing functions take the
  GPU's hooks through `Framebuffer15.gpu` (`GpuHooks`), null on the direct path, whose
  pixels do not change. Tests: `tests/synthetic/poly-gpu.test.mjs`, and Moonlit Gallery's
  tour drawn through the console matches its recorded pictures
  (`demos/moonlit-gallery/test/console.test.mjs`).
- Harbor Night (F7): a collapsible hardware panel (the strict check's counts and report
  each frame, a view of video memory, switches for quad split, near plane, fog and
  dither, which change the picture but never the game) and a sound card that plays notes
  and a test tune through `@rosie-engine/poly/audio` with Web Audio. README: what poly
  models of the era and what it leaves out; `docs/media/harbor-night-vram.png`.
- poly table divide (F8): `RendererOptions.divide: 'exact' | 'table'` (default
  `'exact'`, every picture as before) and `divideTable` / `DIVIDE_MAX`: the perspective
  divide by a reciprocal table refined twice, as the era's geometry coprocessor did it,
  within two units of the exact 1.16 quotient and saturating just under 2.0 when a point
  is nearer than half the focal length. Harbor Night's panel has the switch. Tests:
  `tests/synthetic/poly-divide.test.mjs`.
- poly `SpuPcmSource` (F6's host path): a `VirtualSpu` as core's `PcmSource`, so web's
  `PcmStreamSink` plays it. It mixes a playback copy of the game's unit a frame at a time
  (never the unit itself, and nothing of it goes in snapshots), counting its own frames:
  whenever the game's unit changes, the copy takes it again with each voice moved to the
  frame being mixed, so notes keyed on while the sink renders ahead play whole, held
  voices carry on, and the reverb never breaks (a seek places the voices again and keeps
  the tail). Muted voices come back as soon as they are unmuted. Harbor Night's sound card
  now plays through `PcmStreamSink` and `AudioSync`.

- nes: the sprite overflow flag (`docs/PLAN-nes-fidelity.md` F1). `nesSpriteOverflow(ppu,
model?)` gives the first line on which the PPU's sprite evaluation sets it: `'hardware'`
  (the default) reproduces the evaluation bug that reads tile, attribute and X bytes as Y
  after 8 sprites are found, `'ideal'` the first line with more than 8. Always against the
  hardware's 8 per line, whatever `spriteLimit` a renderer draws with. Computed when called
  (call it after a render), not by the renderers, so games that never read it do not bundle
  it. Not part of snapshots.
- nes: greyscale and colour emphasis (`docs/PLAN-nes-fidelity.md` F2). `PpuMask` takes
  optional `greyscale` (colour index & 0x30) and `emphasis` (0..7: red, green, blue);
  `PpuRenderer` and `drawNesTo` draw them, backdrop included. The system palette may now
  hold 512 colours (eight emphasis sets); with 64 the sets are derived
  (`EMPHASIS_ATTENUATION`). New: `maskedIndex`, `maskedColor`, `withEmphasis`. Snapshots
  hold the two fields only when on, so existing snapshots and their hashes do not change;
  `tests/synthetic/nes-fidelity.test.mjs` pins them.
- nes: line writes (`docs/PLAN-nes-fidelity.md` F3). `VirtualPpu.setLineWrites` takes
  `PpuLineWrite`s, plain data like the SNES's HDMA: `mask` (any mask field), `control`
  (background or sprite pattern table) and `palette` (one palette RAM cell), each from the
  start of its line to the end of the frame. A PPU takes them only with the option
  `lineWrites: NES_LINE_WRITES` (otherwise it refuses them, and snapshots holding some), so
  games without them do not bundle the check and the cursor. `PpuRenderer` draws them; `drawNesTo` picks a
  frame with line writes line by line (colour changes as `paletteLines`, which
  `STYLE_NES_STRICT` reports). The overflow flag for a line follows the mask of the line before (when it is evaluated). Snapshots hold
  `lineWrites` only when there are some. Shared line helpers: `nesBackgroundLine`,
  `PpuLineCursor` (`VirtualPpu.newLineCursor`), and `nesSpriteLine` takes the line's
  registers. Changes in the middle of
  a line stay out of scope.
- nes: the sound chip's waveforms in a new entry point, `@rosie-engine/nes/apu`
  (`docs/PLAN-nes-fidelity.md` F5). `NesApuSynth` plays scores (`NesApuScore`: register
  writes per video frame, with a loop) for the console's sound commands as 16-bit PCM:
  `renderMusic`, `renderSfx`, `sfxFrames`, and `frame(state)` for one frame of any
  `AudioCommandState` (`VirtualApu`). `Apu2A03` is the chip: two pulses (duty, envelope,
  sweep and its muting), triangle (linear counter), noise (15-bit shift register, both
  modes), DMC (delta samples from up to 16 KiB of sample memory), the 4- and 5-step frame
  counter and the non-linear mixer, NTSC and PAL, in integer timer events. Samples are
  locked to video frames (48 kHz by default: 800 per frame at 60 fps, PAL 960 at 50); each
  chip counts from its power-on level, so silence is 0; seeking replays from keyframes, so a
  position always gives the same samples. `scoreFromNotes` and `notePeriod` write scores
  from notes. `NesApuPcm` is core's `PcmSource` over the synth (`seekMusic`, `startSfx`,
  `setMutedChannels`, `render` into left and right, with an integer DC blocker), so web's
  `PcmStreamSink` plays it. Games that do not import the entry are unchanged.
- firefly-night: a "Synthesize the sound chip" switch in the Hardware panel plays the
  same music and effects through `NesApuSynth` and `PcmStreamSink` instead of Web Audio
  voices (`synthBank()` turns `content/sound.ts` into chip scores). Page-only: the game's
  state, tapes and goldens do not change. `node scripts/demo-media.mjs --wav` writes the
  golden tape's sound through the synth to `dist-media/firefly-night-synth.wav`.
- nes: CHR ROM bank switching (`docs/PLAN-nes-fidelity.md` F4). `VirtualPpuOptions.chr`
  takes a `ChrBanks` (`new ChrBanks({ rom, bankSize })`: 8 to 256 KiB in banks of 1, 2, 4
  or 8 KiB), which maps the ROM into the pattern tables a bank per slot
  (`VirtualPpu.setChrBank`, `chrBanks`; games without it do not bundle it), and the
  `chrBank` line write switches a slot from a line on. `VirtualPpu.chr` stays the mapped
  window, so the renderers read it as before; with a ROM, writes to the pattern space throw.
  Snapshots hold `chrBanks` (bank numbers and the ROM's FNV-32) only with a ROM; `restore`
  checks the whole snapshot (`ChrBanks.checkSnapshot` included) before it changes anything.
- `npm run test:browsers` (`tests/browsers/run.mjs`): replays every game's golden tapes
  in Chromium, Firefox and WebKit through Playwright and compares each frame with the
  Node recording, so determinism is checked across JavaScript engines. A CI workflow
  runs it on each push to `main` and each pull request.
- core: `PcmSource` (experimental), the contract for a console's sample-accurate sound as
  16-bit stereo PCM (seek by music frame, sound effects, muted channels, render), and
  `RasterOutput.pixelAspect?` (width / height of one pixel; absent = square).
- web: `PcmStreamSink` (experimental), an `AudioSink` that streams a `PcmSource` through
  Web Audio in chunks (`fps`, required and equal to AudioSync's; `volume`, `chunkSeconds`,
  `pauseWhenHidden`, injectable context, timers and clock; `unlock()`, `close()`,
  `volume`). It follows the music on a wall clock: a late unlock or audio-clock drift
  re-seeks the source, and seeks keep the queued chunks, so effects do not skip. `fitCanvas` sets the CSS aspect
  ratio for outputs with non-square pixels; `displaySize(output)`.
- `@rosie-engine/poly` (experimental, new package; depends on core only): 3D in the style
  of the 32-bit consoles with a three.js-like API, in integer maths. A scene graph
  (`Object3D`, `Group`, `Mesh` with a material), geometry builders (`boxGeometry`,
  `planeGeometry`, `fanGeometry`, `discGeometry`), `Scene` (ambient and directional light,
  depth fog), `Camera` (`lookAt`, `orbit`) and `PolyRenderer` (4.12 transforms, whole-pixel
  projection, culling, face lighting, fog, an ordering table instead of a depth buffer).
  Below it: `triangle` in six modes on a 15-bit `Framebuffer15`, CLUT textures,
  `OrderingTable`. For grid games: `GridMap` (`slide`, `lineClear`, `rayLength`,
  `sightFan`) and `gridMesh`. Also `PixelFont` and `PolyScreen`. Harbor Night
  (`demos/harbor-night`) now draws and collides through it instead of its own copy.
  Tests: `tests/synthetic/poly.test.mjs`.
- poly effects (`docs/PLAN-poly-effects.md`, P1 to P7): four semi-transparent mixes
  (`blend`, `add`, `subtract`, `quarter`) for one-color, gouraud and textured faces, with
  semi-transparent texels marked per color (`polyTexture(..., { semi })`); 256-color and
  direct-color textures (`directTexture`) and texture windows (`subTexture`); `sprite` and
  `line` for 2D; `Billboard`; corner normals (`Geometry.normals`, `computeVertexNormals`,
  `cylinderGeometry`, `sphereGeometry`) and up to three lights (`Scene.lights`, which
  replaces `Scene.light`); fog `mode: 'mix'` for textured faces; the renderer's
  `near: 'drop' | 'clip' | 'subdivide'` and `render(..., { viewport })`; a clip rectangle
  and a dither switch on `Framebuffer15`; `AnimationClip` keyframe tracks and
  `Object3D.getObjectByName`; `RenderTarget`; `parseObj` and `quantizeTexture`. The
  rasterizer's inner loops moved to `PolySpans`, lighting to `PolyLighting`, near-plane
  cutting to `PolyClip`. Harbor Night draws the same pictures. Tests:
  `tests/synthetic/poly-effects.test.mjs`.
- Three poly demos, each with a bot replay test and rules tests: Lantern Duel
  (`demos/lantern-duel`, an original 3D fighting game: lit round figures posed by
  `AnimationClip`, sparks, a fireball, best of three against a CPU), Cinder Tide
  (`demos/cinder-tide`, a 2D shoot-'em-up: 256-color sprites, per-line scroll, additive
  and subtractive effects, turned and scaled sprites) and Moonlit Gallery
  (`demos/moonlit-gallery`, the 32-bit 3D limits demo: affine warping, vertex snapping,
  ordering-table errors, the near plane, 15-bit banding, the four mixes, texture depths,
  lighting and fog, render targets). `npm run build:lantern`, `build:cinder`,
  `build:moonlit`.
- poly tools the demos asked for: `transformSprite` (turned and scaled about a pivot) and
  `sprite(..., { fill })` for one-color silhouettes; `semiTexture` (every color mixes, for
  textured `add` glows); `Material.fog: false` for meshes and billboards; the renderer's
  `backFaces`, `nearFaces` and `offPicture` counts; `nearMode`, `subdivideSize`,
  `subdivideLevels`, `Camera.focal` and `Camera.near` may change between renders (checked
  at render); `Framebuffer15.dim(x, y, w, h)` and `resetCounts()`; the common
  punctuation (`?`, `,`, `/`, `+`, `=`, brackets and more) in `FONT_3X5`;
  `AnimationClip.apply` remembers the objects it moves. A negative scale mirrors a figure
  (documented). Tests: `tests/synthetic/poly-tools.test.mjs`.
- `seedRandom`, `nextRandom` and `randomBelow` (core, stable): a seeded xorshift32
  generator kept in the game state as one integer. Lantern Duel and Cinder Tide use it in
  place of their own copies (the same numbers, so their states are unchanged).
- The poly demos use the new tools: Cinder Tide draws its turned sprites with
  `transformSprite`, its shadows flattened from the sprites with `fill` and its hit flashes
  as white silhouettes; Lantern Duel's glows and sparks use `semiTexture` and its lanterns,
  shot glows and sparks `fog: false`; Moonlit Gallery shows the renderer's three skip
  counts, dims its panels with `dim(x, y, w, h)`, uses the built-in font and one renderer
  per ordering-table size. Their pictures changed (re-recorded `expected.json`); their
  states did not.
- `VectorFont` (poly, experimental): smooth text from a stroke font (`SANS_STROKES`,
  original glyphs: capitals, digits, punctuation; `strokeArc` for fonts of your own),
  rendered once per size with 4 x 4 samples into glyphs whose edges mix half and half
  with the picture, as 32-bit games softened their fonts. Deterministic, so it stays in
  the picture hash. The four poly demos draw their text with it instead of the 3x5 pixel
  font (pictures re-recorded; states unchanged).
- README pictures of the poly demos: `npm run media` now also renders Harbor Night,
  Lantern Duel, Cinder Tide and Moonlit Gallery from their bots (stills, and animations at
  320x240), shown under the poly section.
- `CycleBudget.snapshot()` and `restore(snapshot)` (`@rosie-engine/core/retro`): the budget's
  state as plain data (`CycleBudgetSnapshot`), so a game can keep slowdown in its own state
  and replay, verify and roll it back. `restore` throws a `RangeError` for state no budget
  could be in. Tests: `tests/synthetic/optimization.test.mjs`.
- A fourth sample game, Firefly Night (`games/firefly-night`, NES): a catching game that
  keeps the hardware limits on. Scanlines with more than 8 sprites drop the rest, sprites
  take turns (flicker), OAM fills at dawn, a crowded night slows down through
  `CycleBudget`, the jar's light grows by 16x16 palette blocks, the score line sits on a
  scroll split, panning up the trees into the morning sky (after a night or with the
  panel's look-up switch) shows the wrong row at one edge (the plane is 30 rows with
  vertical mirroring; the panel switches to horizontal mirroring, where the right edge
  goes wrong instead, or to four-screen VRAM with no errors), and sound effects take music
  channels through the APU's one effect voice. A panel beside the screen shows the limits
  and switches them; the switches are host commands in the tape. Golden tapes
  (`npm run golden:firefly`), README pictures (`npm run media`, including both edge
  errors beside four-screen VRAM) and a README section on which limits are modelled and
  which are not.
  Plan: `docs/PLAN-nes-limits-demo.md`.
- `scripts/demo-media.mjs`: per-game `every` and `delay` for animations, and
  `--only=<game>`.
- snes (fidelity P1, `docs/PLAN-snes-fidelity.md`): direct color (`ppu.directColor`), EXTBG
  (`ppu.extBg`, Mode 7's BG2 with per-pixel priority) and two HDMA targets, `'mode'` (BG
  mode and BG3 priority from a line on) and `'bgRegs'` (a layer's tilemap / tile address).
  All off by default; snapshots carry `directColor` / `extBg` only when on.
  `snesDepthTable` takes an optional `extBg`; `layerMapAddress` is new. The render2d
  translation draws all of them with the same pixels. Tests:
  `tests/synthetic/snes-modes.test.mjs`.
- `@rosie-engine/snes/dsp` (experimental, new entry point; fidelity A1): `SnesDsp`, a model
  of the SNES sound DSP in integer maths: 64 KiB audio RAM with a sample directory, eight
  voices playing BRR samples (`decodeBrrBlock`, `decodeBrr`) with 14-bit pitch, four-tap
  interpolation (`SNES_DSP_GAUSS`, an approximation generated by
  `scripts/snes-gauss-table.mjs`), ADSR and GAIN envelopes (`SnesEnvelope`, `adsrBytes`),
  voice and main volumes, key on / off (`SnesDspVoice.keyOn` says whether the first block
  ends the sample), ENDX, ENVX / OUTX; an end block without loop is silenced when decoded; `dspSamplesForFrame` splits
  32 kHz exactly into video frames. Snapshots for checkpoints. Not the SPC700: registers
  are fields a sequencer writes. Tests: `tests/synthetic/snes-dsp.test.mjs`.
- snes/dsp (fidelity A2): noise (`noiseOn`, `noiseRate`, a 15-bit shift register), pitch
  modulation (`pitchMod`) and the echo (`SnesEcho`: a delay line in audio RAM, 16 ms per
  step, an 8-tap FIR, feedback, echo volumes, `echoOn` per voice, writes off by default).
- snes/dsp (fidelity A3): song data and its player. `SnesSong` (instruments as BRR with
  loop, root pitch, ADSR or GAIN; notes with start frame, length, voice, semitone, volume,
  pan; loop point; echo settings), `snesAramLayout` (sample directory, samples and echo
  placed in audio RAM, with a clear error when they do not fit), `notePitch`,
  `SnesSequencer` (keys notes on and off frame by frame) and `SnesDspSource`: music as a
  pure function of (track, frame), so `seekMusic` after a restore or rollback gives the
  samples continuous play gives, using host-side checkpoints (saved on seeks and while
  the music plays; `prepare(track, frames, budget)` builds them ahead in slices;
  `seekFrames` gives the cost of the last seek). Sound effects take voices from the music
  while they play and go on across a seek. A song without a loop keys off its notes at
  its end. `renderSnesSong` renders a song for tests and tools.
  Tests: `tests/synthetic/snes-dsp-song.test.mjs`.
- snes/dsp (fidelity A4): build-time sample tools. `encodeBrr` (integer and
  deterministic: every filter and shift per block, nibbles chosen against the exact
  decoder, filter 0 on the first and loop blocks, loop start on a 16-sample boundary, a loop
  repeated until it ends on a block so it never plays padding), `resamplePcm` (integer
  linear), `readWav` (8- / 16-bit PCM, also WAVE_FORMAT_EXTENSIBLE, to mono) and
  `snesAramReport` (how the 64 KiB are shared, without throwing when they do not fit).
  New command `rosie-brr in.wav out.brr [--rate N] [--loop SAMPLE]` in `packages/snes/bin`.
  Tests: `tests/synthetic/snes-brr-encode.test.mjs`.
- snes (fidelity P2): `SnesRenderer.spriteFlags` / `SnesStageDraw.spriteFlags` (range over
  and time over per line and per frame, as STAT77 reports them: every line out of force
  blank is evaluated, shown or not, and a sprite at X = -256 counts toward the 32),
  `ppu.obj.firstSprite`
  (priority rotation; in snapshots only when set), `SnesConsole.spriteDropOrder`
  (`'rosie'` default, `'hardware'` drops the front sprites' slivers on a time over; in
  console snapshots only when not the default), `snesSpriteLoad` / `drawSnesSpriteLoad`
  debug views. Defaults draw exactly as before. Tests: `tests/synthetic/snes-sprites.test.mjs`.
- snes (fidelity P3): BG modes 2 and 4 with offset-per-tile (BG3's tilemap scrolls BG1 /
  BG2 per 8-pixel column; mode 4's 8bpp BG1 takes direct color), as HDMA `'mode'` targets
  too; `optEntry` and `writeOffsetColumns` helpers. The render2d translation draws these
  rows as per-line planes (`SnesStageOpt`) with the same pixels. Tests:
  `tests/synthetic/snes-opt.test.mjs` (with a per-pixel reference), `render2d-snes`.
- snes (fidelity P4): hi-res. `VirtualSnesPpuOptions.hires` / `SnesConsole({ hires: true })`
  (picture 2 * width wide, `SnesConsole.pixelAspect` 0.5), BG modes 5 and 6 (16-pixel-wide
  tiles, sub / main half-pixels interleaved; mode 6 with offset-per-tile), `ppu.pseudoHires`
  (snapshot only when set; `hires` too, checked on restore). A normal console shows the
  main half-pixels of modes 5 / 6. Even (sub) half-pixels get color math as bsnes does
  (blended with the main or fixed color; a transparent sub pixel is CGRAM 0). The render2d
  translation draws a hires PPU, or any frame with a row in mode 5 / 6, as the renderer's
  frame (one true-color image). Tests: `tests/synthetic/snes-hires.test.mjs`.
- snes (fidelity P5): interlace. `VirtualSnesPpuOptions.interlace` / `SnesConsole({
interlace: true })` (both fields woven into a picture 2 * height tall; `pixelAspect` 2,
  or 1 with `hires`), `ppu.bgInterlace` (modes 5 / 6 read BG line 2y + field) and
  `ppu.objInterlace` (every other sprite row); all in snapshots only when set, `interlace`
  checked on restore. Tests: `tests/synthetic/snes-interlace.test.mjs`.
- snes: `STYLE_SNES_HIRES` (512x224 / 239 / 448 / 478 and 256x448 / 478, 16 colors per tile,
  two backgrounds)
  in `@rosie-engine/snes/render2d`; `SnesDspSource` implements core's `PcmSource`, so web's
  `PcmStreamSink` plays it.

- poly: `adsrFromRegisters(adsr1, adsr2)` in `@rosie-engine/poly/audio` turns the era's
  two envelope register words into an `Adsr`, counting the samples each phase takes with
  the hardware's integer steps (linear and exponential, rates capped at ten seconds). The
  sustain phase's own slope is dropped and one curve serves decay and release.
- poly: `VramImport` reads the era's own texture data without conversion: `VramImage` (a
  rectangle of 16-bit video-memory units), `textureFromVram` (4, 8 or 16 bits a texel,
  addressed as a page and (u, v), padded to powers of two with texel 0), `clutFromVram`,
  `clutPosition` / `clutWord` (a clut word's corner and back), and `readTim` /
  `timTexture` for TIM files (4, 8 and 16 bits; 24-bit and mixed refused).
- poly: sequenced music in `@rosie-engine/poly/audio`. `SpuSequencer` plays a `SpuSong`
  (MIDI-like events in ticks: note on and off, program, controller, pitch bend, tempo; an
  optional loop) through a `SpuBank` (programs of tones: sound, key range, root key, fine
  tuning, volume, pan, envelope, bend range) on a VirtualSpu's voices. Its state is plain
  data with `snapshot` / `restore`; events land on frames, the tick clock keeps its
  remainder. Controllers 7, 10, 11, 120, 121 and 123; the sustain pedal is left out.
  `readSeq` reads SEQ files (loop marks from controller 99 values 20 and 30; SEP files are
  not read). `tonePitch` and `toneVolume` are the integer arithmetic it uses.
- `examples/poly-color-cycle.mjs`: color cycling with a shared color table, on the direct
  path (one `clut` array) and through `PolyConsole` (one table place in VRAM, rewritten
  with `gpu.write`); it checks that both draw the same pixels, and a synthetic suite runs
  it.
- poly: `readVab` reads VAB instrument files (header and body together or apart) into a
  `SpuBank` and its samples, named by `name(n)`: tones keep their key range, center key,
  fine tune, upward bend range and reverb flag; volume and pan combine the tone's, the
  program's and the bank's; envelopes go through `adsrFromRegisters`. Vibrato, portamento
  and priorities are left out.
- poly: `VirtualSpu.setPitch` and `setVolume` change a sounding voice from the current
  frame on. A pitch change records where it happened (`SpuVoice.seg`), so the sample
  position carries on without a jump in the mixer and in the end of a sound that does not
  loop. Voices that never change pitch are as before (golden tapes unchanged).

**Changed**

- snes: `SnesRenderer`, `VirtualSnesPpu` and `SnesStage` are split by step so the SNES
  fidelity work (`docs/PLAN-snes-fidelity.md`) fits the file-length limits. No behaviour
  change. New experimental modules: `SnesRegisters` (register types), `SnesOam`
  (`packSnesSprites`), `SnesSpriteLine`, `SnesBgLine` (`snesBgLine`, `snesTileLine`,
  `snesMode7Line`), `SnesLineRegs` (`snesLineRegs`, `applySnesHdma`), `SnesColorMath`
  (`snesWindowLine`), and in `@rosie-engine/snes/render2d` `SnesStageRows` and
  `SnesStageTiles`. Existing names keep their declarations; the API report lists some
  under their new module.
- Stable now (were experimental): `ReplaySession`, `BehaviorRecorder` (`recordBehavior`,
  `firstBehaviorDifference`, `fnv32`) and `SeededRandom`. Every game host and the poly demos
  run on `ReplaySession`, every golden suite on `BehaviorRecorder`, and neither has had a breaking
  change since 0.14.0; `SeededRandom` cannot change without changing every replay that
  uses it. The README's Stability section now sorts the packages into a primary tier
  (core, nes, web) and extensions (snes, render2d, poly, experimental as a whole) and says
  when a module becomes stable.
- poly: `VirtualSpu.play` names the allowed range when it refuses a pitch or a volume
  (`volume 16383,16383: one or two integers 0..128 (128 = full)`). Comments now say that
  a hand-written `PolyTexture` needs `shift`, that textures may share one `clut` array for
  color cycling, and that block ADPCM data in the era's own layout loads without
  `encodeAdpcm`; core's `fixedAtan2` shows how to round to N directions. The README says
  poly draws in software only, with measured costs.

## 0.15.0

render2d: a general-purpose 2D renderer next to the virtual consoles. A game draws images,
tilemaps, text, rects and lines on a `Stage` (up to 1280x720, software or WebGL2) and opts
into console limits rule by rule (`STYLE_NES*`, `STYLE_SNES*`), or keeps writing PPU state
and draws it through render2d with the same pixels (`useNesRender2d`, `useSnesRender2d`).
`stageToNes` proves a strict frame is one the NES can draw. `PpuRenderer` and
`SnesRenderer` stay the default and the reference. A third sample game, Glowmoth Hollow, is
written for render2d.

Nothing is removed or renamed: games on 0.14.0 build unchanged and draw the same pixels.
Their tapes and golden files are unchanged. The render2d side of nes and snes lives in
separate `./render2d` entries, so games that do not use it do not bundle it.

**Added**

- `@rosie-engine/render2d` (experimental): a general-purpose 2D software renderer, Phase 1
  of `docs/PLAN-render2d.md`. `Stage` is a `RasterOutput` up to 1280x720 (`STAGE_MAX_WIDTH`,
  `STAGE_MAX_HEIGHT`) that a game's `present` fills from scratch each frame (`begin`, then
  `image`, `tilemap`, `rect`, `line`, `text`, `clip`, ordered by `layer`). Images rotate
  (`ANGLE_UNITS`) and scale (8.8) about their centre, flip, blend (per-pixel alpha times
  0..16) and tint. `Image2d` (packed RGBA, `rgba`, `frame`, `frames`, `fromRgba`),
  `tileset`, `tileMap` and `BitmapFont`. Integer maths throughout: the same picture on every
  engine. No snapshot is needed: `ReplaySession` and `RollbackSession` present again after
  going back. Tests: `tests/synthetic/render2d.test.mjs`.
- render2d assets, Phase 2 of the plan: `AssetPack` (one `.r2d` file of images, frames,
  groups, fonts and tilesets; images with at most 256 colours are stored indexed),
  `encodeAssetPack`, `buildAssetPack` (PNG files and a JSON spec → a pack, with style checks
  per frame, tile or glyph: `colorsPerSprite`, `tileSize`, `alpha: "binary"`, `palette`;
  each problem names the image, region, rule and pixel), the `rosie-pack` command
  (`bin/rosie-pack.mjs`; fails on a style problem unless `--warn`), and `decodePng` /
  `imageFromPng` / `inflateZlib`, a PNG decoder in plain TypeScript with no colour
  management. Tests: `tests/synthetic/render2d-assets.test.mjs`.
- render2d camera, Phase 3 of the plan: `stage.view(x, y)` makes the commands after it
  take world coordinates (`view()` goes back to the screen); `stage.visible` tests a world
  rectangle against the clip. Tilemaps take `parallax` (8.8 share of the view's movement)
  and `wrap` (`true`, `false`, or one axis: `'x'`, `'y'`), and draw only the visible part
  of any map. `tileAt` / `setTile` read and change a map. `Camera2d` (`camera2d`,
  `followCamera` with dead zone, lerp and world bounds, `clampCamera`, `parallax`) is plain
  integer data for the game's state, so it snapshots and replays. Tests:
  `tests/synthetic/render2d-camera.test.mjs`.
- render2d style rules, Phase 4 of the plan: `new Stage(w, h, style)` with rules
  `resolution`, `palette` (a colour list or `'bgr555'`, applied to the finished picture),
  `rotation`, `scale`, `alpha` (allowed levels), `spritesPerLine` (front-most first;
  rows past the limit are not drawn; optional flicker by `begin`'s new `frame` argument)
  and `tileSize`, each `'check'` (draw as asked, report) or `'enforce'` (apply). Presets
  `STYLE_FREE`, `STYLE_NES`, `STYLE_NES_LOOSE`, `STYLE_SNES`; `checkOnly`; `NES_COLORS`.
  `stage.violations` lists the broken rules of the last frame; `styleReport` turns them
  into lines for `DebugOverlay`'s `extra`. Images take `sprite: false` to be left out of
  the sprite count. Tests: `tests/synthetic/render2d-style.test.mjs`.
- `games/glowmoth-hollow`: the render2d sample game, Phase 5 of the plan. An original
  platformer drawn with `STYLE_NES_LOOSE` (no style violations on any frame of the bot's
  run), using `Camera2d`, parallax tilemaps, `tileAt` collisions and `BitmapFont`, with a
  bot that plays to the door, golden tapes, and replay, rewind and rule tests.
  `npm run build:glowmoth`, `npm run golden:glowmoth`.
- render2d WebGL backend, Phase 6 of the plan: `StageGl.create(canvas)` (null without
  WebGL2) and `gl.draw(stage)` draw a Stage's frame on the GPU: images as instanced quads
  batched by image and clip, tilemaps in one shader pass each, rects and lines (the same
  Bresenham pixels), clips as scissors, rows dropped by `spritesPerLine`, and an enforced
  palette (exact nearest colour, or `bgr555`) when the picture is shown. Images and maps
  are uploaded once; `refresh` after changing one. `readPixels` for comparisons.
  `stage.frame()` gives the sorted draw list with the style rules applied (`StageFrame`),
  `planFrame` turns it into GPU operations. Golden tests stay on the software renderer.
  `demos/render2d-webgl` compares the two in a browser; Glowmoth Hollow takes `?gl`.
  Tests: `tests/synthetic/render2d-gl.test.mjs`.
- render2d with the virtual consoles, Phase 7 of the plan: `stage.output(source, x, y,
options)` draws any `RasterOutput` (`NesConsole`, `SnesConsole`, another `Stage`) as an
  image, with the image options (`layer`, `scale`, `alpha`, flips, ...) and style rules.
  The picture is read when it is called; outputs are not sprites unless `sprite: true`.
  `StageGl` uploads an output's picture again each frame. Tests:
  `tests/synthetic/render2d-output.test.mjs`.
- render2d palettes and indexed art, Phase 8 of the plan: `Palette` (up to 256 colours;
  `set`, `setAll`, `cycle`; each command keeps the colours it was added with) and
  `IndexedImage` (one index a pixel, index 0 transparent unless `transparentZero: false`,
  `fromImage`). Images and tilemaps take `palette` and `paletteOffset`; tilemaps also
  `paletteSize` and `frontLayer`. Tile maps gain per-cell attributes (`attrs`, `tileAttr`:
  palette number, flips, front) and `setTile` takes them. Style rules `colorsPerTile` and
  `subPalettes` check or enforce indexed art at run time; `STYLE_NES` and `STYLE_SNES` set
  them. Asset packs keep indexed images (`pack.indexed`) and named palettes
  (`pack.palette`); the build spec takes `palettes` and `indexed`. `StageGl` draws indexed
  art with index and palette textures. Tests: `tests/synthetic/render2d-palette.test.mjs`.
- render2d per-line parameters, Phase 9 of the plan: tilemaps take `lineScrollX` and
  `lineScrollY` (one value per picture row, added to the scroll), indexed images and
  tilemaps take `paletteLines` (palette colour changes from a row down; `paletteLines()`),
  and `stage.lineBackground(colors)` sets one background colour per row. `StageGl` draws
  per-line scroll and backgrounds on the GPU; a frame with `paletteLines` is drawn by the
  software renderer and shown through the GPU (`StageFrame.software`). Tests:
  `tests/synthetic/render2d-lines.test.mjs`.
- render2d affine tilemaps, Phase 10 of the plan: the `affine` option turns and scales a
  tilemap through an 8.8 matrix about a centre, with `affineLines` for a matrix per row
  (perspective floors) and `outside` for wrap, clear or a fill tile. The integer steps are
  the SNES's Mode 7, and the tests match `SnesRenderer`'s Mode 7 pixel for pixel. `StageGl`
  draws it in the tilemap shader. Tests: `tests/synthetic/render2d-affine.test.mjs`.
- render2d composite, Phase 11 of the plan: commands take `screen` ('main', 'sub',
  'both'), `math` and `mosaic`; `stage.composite({ math, brightness, bits })` adds or
  subtracts (optionally halved) the sub screen or a fixed colour, sets brightness 0-15
  (also per row), and with `bits: 5` computes at the SNES's precision. A GPU backend draws
  such frames in software. Tests: `tests/synthetic/render2d-composite.test.mjs`.
- render2d windows, Phase 12 of the plan: `stage.windowSpans(w1, w2)` sets two column
  spans (fixed or per row); a command's `window` hides it inside or outside them,
  combined with or / and / xor / xnor; `composite({ colorWindow })` clips the main colour
  to black or prevents colour math, like the SNES colour window. Tests:
  `tests/synthetic/render2d-windows.test.mjs`.
- render2d replaces the console renderers' drawing, Phase 13 of the plan, in new entry
  points `@rosie-engine/nes/render2d` and `@rosie-engine/snes/render2d`:
  `drawNesTo(nes, stage)` and `drawSnesTo(snes, stage)` translate PPU state into Stage
  commands with the same pixels as `PpuRenderer` / `SnesRenderer` (random-state comparison
  tests; `nesStageDraw` / `snesStageDraw` give the translator), and `useNesRender2d` /
  `useSnesRender2d` make `render()` go through them (the consoles' new `renderHook`). Both
  games' golden tapes pass on that path (`golden-render2d.test.mjs`). Only those entries
  import `render2d`, so games on the console renderers do not bundle it (a layering test
  checks it). Sprite picking is shared as
  `nesSpriteLine` / `snesSpriteLine`. Images take `live` (re-uploaded each frame on the
  GPU). `StageOutput(stage, audio)` gives render2d games sound state (`VirtualApu` or
  `VirtualSnesAudio`) that snapshots keep. Tests: `tests/synthetic/render2d-nes.test.mjs`,
  `render2d-snes.test.mjs`, `render2d-sound.test.mjs`.
- The NES render2d translation reports the sprite-0 hit (same rules as `PpuRenderer`), and
  `NesConsole.sprite0Hit` gives the hit from whichever path drew last (`render()`, either
  way, or `drawNesTo`). The old renderers stay as the default and the reference.
- render2d style rules for hardware limits past the look: `spritesPerFrame`, `spriteSizes`,
  `tileCount` (check only), `paletteBlock` (shared palette per block, like the NES's 16x16
  attributes), `backgroundLayers` (different maps per frame) and `effects` (which of
  `STYLE_EFFECTS` a frame may use; enforce leaves the others out). New presets
  `STYLE_NES_STRICT` and `STYLE_SNES_STRICT` add them to `STYLE_NES` / `STYLE_SNES`, which
  are unchanged. The NES and SNES translations keep to their strict preset's new rules in
  every random state. Tests: `tests/synthetic/render2d-style-limits.test.mjs`.
- The `resolution` style rule takes `sizes` (a list of `[width, height]`) and lets
  `width` or `height` be left out (any value on that side). `STYLE_NES_LOOSE` now asks
  only for 240 rows, so wide NES-style pictures work; `STYLE_SNES` also allows the
  256x239 overscan size. `STYLE_NES` / `STYLE_NES_STRICT` stay at 256x240.
- The NES translation (`drawNesTo`, `useNesRender2d`) works when something changes, not
  every frame. The background is one cached image per nametable page, decoded again only
  when its bytes, the CHR or the background pattern table change, drawn as a few image
  commands per scroll band; sprites are one image command each when no line is over the
  limit and no sprite behind the background is above an overlapping one in front. Per-line
  scroll effects (more than 16 bands) and those sprite cases keep the previous tilemap and
  line-by-line images. Pixels and sprite-0 hits are unchanged (random-state tests,
  lumen-spire's render2d golden). On lumen-spire's frames `render()` through render2d
  went from 840 to 230 microseconds, below PpuRenderer's 290 (Node). With StageGl an
  unchanged picture uploads nothing. `NesStageDraw` reports `decodedPages` and
  `spritePath`.
- StageGl shares its compiled programs among every StageGl on one WebGL context, so one
  made again on the same canvas compiles nothing; its header says to keep one StageGl per
  canvas.
- PpuRenderer is as fast as in 0.14.0 again (within about 2%): sharing the sprite-line
  code with the render2d translation had made a frame 27% slower, as every line cleared
  and scanned all columns. A line now packs each column into one byte (`pixels`, with the
  `LINE_INDEX`, `LINE_BEHIND` and `LINE_ZERO` bits) and records the columns its sprites
  touch (`from`, `to`), so only those are cleared and merged. Pixels are unchanged.
- `nesPalette(source, colors)` takes a system palette as `[r, g, b]` entries too, the form
  `NesConsole` takes, so a game with its own palette passes it as it is. A test draws with
  a custom palette both ways and gets PpuRenderer's pixels.
- Lumen Spire's tsconfig references `@rosie-engine/web`, which its host imports: building
  the game on its own (`tsc -b games/lumen-spire`) failed with TS2307 when web was not
  built yet. `clean-source.test.mjs` now checks that every package's and game's tsconfig
  references each engine package its code imports.
- `docs/EVALUATE-render2d-round-2.md`: a narrower follow-up for a game whose first
  evaluation measured nothing: fix the locked install (time-boxed), the engine update on
  its own, then the picture through a PPU projection (A0) and through render2d (A1), with
  whole-frame comparisons and measured costs. Levels B and C are left out.
- `docs/EVALUATE-render2d-for-nes-games.md`: a game-agnostic instruction to evaluate
  whether a 0.12 NES game can draw through render2d with every frame unchanged (level A:
  `useNesRender2d`; B: render2d drawing beside the NES picture; C: parts of `present` as
  Stage commands from the game's own tiles and palettes), with what to measure and report.
  After a first evaluation it also covers games whose picture does not come from
  `NesConsole.render()` (a PPU projection first, A0, then render2d, A1), custom system
  palettes (the `STYLE_NES*` presets enforce `NES_COLORS`), and missing tooling (record it,
  carry on, mark results provisional).
- NES art as render2d assets, in `@rosie-engine/nes/render2d` (experimental): `nesTileset`
  (tiles as drawn rows, what `setTile` takes), `chrTileset` (CHR bytes), `tileFrame` (a
  tile as an image frame, for sprites) and `nesPalette` (a `PaletteSet` or palette RAM as a
  32-colour `Palette`). A 0.12 NES game can draw its existing tiles and palettes on a Stage
  without redrawing them; a test draws a background and sprites both ways and gets
  PpuRenderer's pixels. `NesStageDraw` builds its tileset with `chrTileset`.
- `stageToNes(stage)` in `@rosie-engine/nes/render2d`: the reverse of the render2d NES translation.
  It turns a finished 256x240 frame into `VirtualPpu` state (CHR, four-screen nametables,
  attributes, palette RAM, OAM, scroll and splits), or lists why the NES cannot show it.
  `NES_SYSTEM_PALETTE` is `NES_COLORS` as the renderer's `[r, g, b]` list. Random frames
  that keep to `STYLE_NES_STRICT` convert and `PpuRenderer` draws them to the same pixels.
  Tests: `tests/synthetic/stage-to-nes.test.mjs`.
- More render2d style rules, closing what stageToNes found: `draws` (allowed kinds of
  draw, `STYLE_DRAWS`), `indexedArt`, `tint`, `spriteArea`, `spriteSizes.oneSize`,
  `tileCount.countEmpty`, the `frontLayer` and `tileFlip` effects, and the check-only
  `onePalette`, `paletteRanges`, `scrollPlane` and `clip`. `STYLE_NES_STRICT` uses them all:
  a frame none of its check-only rules reports converts with `stageToNes` and draws the
  same on the NES renderer (200 random frames full of violations in the test).
  `stageToNes` maps colours through the frame's palette rule and keeps alpha-0 sprites in
  OAM. `PaletteMap` is exported.
- `Stage.ts` split in three: `Stage` keeps the drawing calls and the command list,
  `StyleChecker` applies the style rules and `SoftwareRenderer` draws a `StageFrame`, the
  same way `StageGl` does. `StageFrame` (its own module) is the documented backend
  contract and now carries the frame's `composite` and `windows` state, so a frame alone
  is enough to draw it. Internal flags for text glyphs and hidden sub-screen draws became
  parameters. Pixels are unchanged.
- `visibleCells(command, visit)`: the cells a tilemap command shows, row by row, exactly.
  The style rules' cell checks, the `scrollPlane` rule and `stageToNes` share it, instead of
  three walks of their own; the NES sprite-0 test reads the map with `tileAt`. The cell
  rules (`colorsPerTile`, `subPalettes`, `paletteBlock`, `paletteRanges`, `tileCount`, the
  `tileFlip` effect) now see only the cells each row shows. With per-line scroll they used
  to count every cell any row's scroll could reach, even rows past the map.
- render2d knows no console: `STYLE_NES`, `STYLE_NES_LOOSE`, `STYLE_NES_STRICT` and
  `NES_COLORS` move to `@rosie-engine/nes/render2d`, `STYLE_SNES` and `STYLE_SNES_STRICT`
  to `@rosie-engine/snes/render2d`, built from the PPU size constants. render2d keeps
  `STYLE_FREE` and the rules. render2d cannot re-export them (it would then depend on its
  consoles), so imports change; glowmoth-hollow now depends on `@rosie-engine/nes`.
- Lint enforces the code length limits in CLAUDE.md: 100 lines per function, 800 per file
  (content data exempt). Code already over them is listed in `LENGTH_DEBT` in
  `eslint.config.mjs` at its length then, so it can only shrink.
- `Stage.ts` is under 800 lines (1,041 before): the drawing options, their documentation
  and their checks (`perRow`, `checkAffine`, `checkComposite`, `windowRows`) move to
  `StageOptions.ts`. Option types are exported as before; `LayerOption` is now exported too.
- No function is over 100 lines any more, so `LENGTH_DEBT` is gone and the limits hold
  everywhere. Split into named helpers by step, with the same pixels, messages and API:
  `stageToNes` and `fillPlane`, `SnesStageDraw.draw`, `SnesRenderer.render`,
  `checkStyleRules`, `StyleChecker.checkCells`, `SoftwareRenderer.drawTilemap`,
  `decodePng`, `planFrame`, and in the games `createInspector`, `drawBattle` and
  `drawField`. The golden tapes are unchanged; tilemap drawing measures within about 3%.
- Faster checks: `tests/run.mjs` runs suites in parallel (one process per suite, as many
  as there are cores, golden suites first) and now runs the games' suites too (`--games`);
  `--fast` leaves out the golden tapes. `npm run check` takes about 33 s instead of over
  100; the new `npm run check:fast` (no golden tapes) about 14 s.
- `docs/PLAN-limits.md` and `docs/PLAN-render2d.md`; the render2d Phase 0 spike in
  `spikes/render2d-phase0` (results in its `RESULTS.md`).

## 0.14.0

**Added**

- `@rosie-engine/snes` (experimental): a virtual SNES. `SnesConsole`, `VirtualSnesPpu`
  (BG modes 0, 1, 3 and 7, 2/4/8 bpp tiles, 16x16 BG tiles, map sizes up to 64x64, 128
  sprites in all six size pairs, main and sub screens, color math, master brightness,
  forced blank, mosaic, per-scanline HDMA writes), `SnesRenderer` (per-line priority by
  mode, 32-sprite and 34-sliver line limits), tile and color helpers, `SnesTileBank`,
  Mode 7 helpers (`mode7Matrix`, `mode7Perspective`), `VirtualSnesAudio` and the 12-button
  controller. Tests: `tests/synthetic/snes-video.test.mjs`.
- `AudioSync` and its input type `AudioCommandState` in `@rosie-engine/core`, so any
  console's command-model sound unit can drive an `AudioSink`.
- `STANDARD_GAMEPAD` (web) also reports `pad-x`, `pad-y`, `pad-l` and `pad-r`.
- Analog input. `FrameInput` has an optional `axes` (integers `AXIS_MIN`..`AXIS_MAX`,
  -128..127; absent means all centered), read with `frameAxis(input, index)`.
  `InputMapper.setAxis(index, value)` and `InputMapper.axes`; `releaseAll` centers the axes.
  In web, `bindInput` takes `axes` (a `GamepadAxisMap`) and `deadZone`; `STANDARD_AXES` reads
  both sticks and both triggers in `STANDARD_AXIS` order, and `quantizeAxis` does the dead
  zone and rounding. Tests: `tests/synthetic/analog-input.test.mjs`.
- Tape version 4 (`AXIS_TAPE_VERSION`): version 2 plus axes. `encodeTape` writes it only
  when some frame has a non-zero axis, so button-only tapes are still version 2 and existing
  tapes, goldens and hashes are unchanged. Readers older than 0.14.0 refuse version 4 instead
  of dropping the axes. `EncodedFrame` and `TapeFileV2['version']` widen to match.
- `games/saltwind-saga`: an original SNES-style JRPG demo (village, field, shrine, speed
  gauge battles, a boss and an ending), with a bot that plays it to the end in its tests.
- Rewind and saved states. `GameHarness.rewindTo(snapshot)` goes back to an earlier frame
  of the run in place and drops the later tape, so play continues on a new branch.
  `ReplaySession` takes `rewind: { every, keep }` (a snapshot without tape every `every`
  frames, at most `keep`), and has `rewind(frames)`, `rewindable`, `saveState()` and
  `loadState(save)`. A load re-simulates the save's tape and refuses one that does not reach
  its state. `InputLog.truncate` and `HashLog.truncate`. Tests:
  `tests/synthetic/rewind.test.mjs`.
- `RollbackSession` (core, experimental): rollback netplay for 2 to 8 players over any
  transport. Input delay, prediction by repeating the last known input, rollback through
  `rewindTo`, a wait when a peer is more than `maxRollback` frames behind, resending until
  acknowledged (so lost, duplicated and reordered messages are fine), and state hash checks
  with `onDesync`. Once all inputs are known, every peer's tape holds the real inputs.
  Tests: `tests/synthetic/rollback.test.mjs` (simulated latency, jitter, loss).
- web: `broadcastLink` (a BroadcastChannel link: two tabs can play a `RollbackSession`),
  `SaveSlots` (named saves in localStorage that fail softly when storage is off or full),
  and `DebugOverlay` (frame, hash, fps, work time, record size, rewind range and replay
  progress over any game; a key toggles it; a dropped tape file goes to the host).
  Tests: `tests/synthetic/web-host.test.mjs`.
- `ChipAudioSink`: sampled instruments (`samples`: PCM with a loop and a root pitch, played
  at any pitch with `ChipNote.sample`), `echo` (feedback delay with a low-pass on the whole
  mix) and channel muting (`ChipNote.channel`; `setMutedChannels` now mutes those music
  notes instead of doing nothing).
- snes: windows. `ppu.window` holds two spans, per-layer window settings (enable, invert,
  or/and/xor/xnor), main and sub screen masks and the color window (`clip` to black,
  `prevent` math). HDMA `target: 'window'` moves a span per line. Snapshots include
  windows only when set, so existing snapshots and hashes are unchanged.
- snes: debug views (`drawSnesCgram`, `drawSnesTiles`, `drawSnesBgMap` (Mode 7 plane
  included), `snesPaletteColors`, `snesSpriteBoxes`, `snesSpritesPerLine`) and
  `observeSnesConsole` for golden tests. Tests: `tests/synthetic/snes-debug.test.mjs`.
- nes: sprite-0 hit. `PpuRenderer.sprite0Hit` (also `console.renderer.sprite0Hit`) is
  where sprite 0 first met the background in the last rendered frame. Tests:
  `tests/synthetic/hardware-features.test.mjs` (with the SNES windows).
- Saltwind Saga: golden behaviour (two bot tapes, 6,000 frames of pixels, events and
  sound; `npm run golden:saltwind`) and an echo on its sound; its page has the debug
  overlay (`` ` ``). Lumen Spire: R rewinds two seconds, F5 / F9 quick save and continue.
- `spikes/poly-phase0`: the 3D plan's Phase 0 spike (software raster, not a package), with
  its results in `spikes/poly-phase0/RESULTS.md`.

**Changed**

- `ReplaySession.harness` is a getter (it was a readonly field): `loadState` replaces the
  live harness, so read it again after a load.
- `ChipNote.wave` is optional (default `square`).
- `package-lock.json` lists the snes package and Saltwind Saga, which it had missed.
- `@rosie-engine/nes` re-exports `AudioSync` from core instead of defining it. Its
  behaviour is the same; `apply` now takes any `AudioCommandState` (a `VirtualApu` is one).
  Lumen Spire's golden output is unchanged.

## 0.13.0

The engine is named **ROSIE** (Retro Online Sprite Interactive Engine), Rosie for short.
Only names change: the code, its behaviour, tapes and snapshots are identical to 0.12.0.

**Breaking**

- Packages renamed: `@retro-engine/core` → `@rosie-engine/core`, `@retro-engine/nes` →
  `@rosie-engine/nes`, `@retro-engine/web` → `@rosie-engine/web`, including the
  `@rosie-engine/core/retro` and `@rosie-engine/core/lint` entry points. Migration: replace
  the scope in dependencies and imports (`docs/UPGRADE-0.6-to-0.13.md`, step 1.2).

**Unchanged on purpose**

- The tape file format id stays `retro-engine-tape`: it names a file format, and every tape
  recorded so far carries it. Tapes written by 0.13.0 are byte for byte those of 0.12.0.

**Changed**

- README, LICENSE holders ("ROSIE contributors"), the API reports and the docs use the new
  name. `docs/UPGRADE-0.6-to-0.12.md` is now `docs/UPGRADE-0.6-to-0.13.md`, with the rename
  as step 1.2.
- Lumen Spire: imports renamed; state over 6,000 frames and golden output identical.

## 0.12.0

Determinism across machines and browsers, made a written rule with tools. It matters for
replays shared between players, server-side verification and networking, and costs
nothing to adopt now. Neither game used a function this release rules out.

**Added**

- `fixedSin`, `fixedCos`, `fixedAtan2`, `fixedVector`, `isqrt`, `wrapAngle`, `ANGLE_UNITS`
  (4096 per turn) and `FIXED_ONE` (65536): integer math that gives the same result in
  every JavaScript engine. The tables are built with `+ - * /` only, which IEEE 754 makes
  exact; a test pins their hashes. Accuracy: sin within one 16.16 unit, atan2 within one
  angle unit. No function returns -0.
- `@retro-engine/core/lint`: `DETERMINISM_RULES`, ESLint rules (plain data, no
  dependencies) for simulation code. They flag `Math.random`; clocks, timers, DOM, storage
  and network globals; and the Math functions engines may approximate (`sin` ... `pow`,
  `cbrt`, `hypot`) plus the `**` operator. Exact functions (`floor`, `round`, `abs`, `min`,
  `max`, `sqrt`, `imul`, ...) stay allowed.
- README: Determinism rules.
- `docs/UPGRADE-0.6-to-0.13.md` (0.12.0 shipped it as `UPGRADE-0.6-to-0.12.md`) and `docs/PILOT-round-2.md`: game-agnostic instructions to
  upgrade from 0.6.0 and to rerun the core API pilot.
- API report `api/core-lint.api.md`.

**Changed**

- The engine's own core and nes code, and Lumen Spire's simulation, are linted with these
  rules (except ReplaySession, which reads the wall clock to spread verification work, and
  SpriteAtlas, which creates canvases). `npm run lint` builds first, as the config imports
  the built rules.

## 0.11.0

The last API clean-up before 1.0: the browser package draws any console, and the
retro-behaviour helpers have their own entry point. Lumen Spire needed one rename; the
other game on the engine does not use the changed parts.

**Added**

- `RasterOutput` (core): an output's picture as `width`, `height` and `render()` (RGBA).
  `NesConsole` implements it (`width` 256, `height` 240). `SnapshottableOutput` is exported.
- `ConsoleCanvas` (web) draws any `RasterOutput`, of any size, and `fitCanvas` sizes a
  canvas to it.
- `@retro-engine/core/retro`: `CycleBudget`, `FrameScheduler`, `MaskedTileLookup`,
  `ScrollCamera` and `SoundArbiter`, with their types and functions. They are the same
  objects as the main entry's; the main entry keeps exporting them throughout 1.x and is
  planned to drop them in 2.0. (TypeScript cannot mark only one of two export paths as
  deprecated, so the main-entry path is not marked.)
- API report `api/core-retro.api.md`.

**Changed**

- `AudioSink` is defined in core; nes re-exports it, so `import { AudioSink } from
'@retro-engine/nes'` still works.
- `@retro-engine/web` depends on core only, no longer on nes.
- `SlotPool` errors describe the problem (`slot range 3..40 (capacity 32)`, `slot 1 is not
allowed for owner hud`) instead of naming a game's terms. The error types are unchanged.

**Deprecated**

- `NesCanvas` → `ConsoleCanvas` (same behaviour; it is now a subclass).

## 0.10.0

The last 0.x release before 1.0: the API now has a reviewed report and stability labels,
snapshots carry a version, and the one known trap in the visitors is removed. Every
breaking change is here so that 1.0 can be API-stable.

**Added**

- API reports: `api/core.api.md`, `api/nes.api.md`, `api/web.api.md` list every export with
  its declaration and stability (stable, experimental or deprecated). `npm test` fails when
  the built API differs from them; `npm run api` rewrites them after a deliberate change.
- Stability labels. Experimental (may change in a minor version): `ReplaySession`,
  `BehaviorRecorder`, `Animation`, `LruCache`, `MusicLoop`, `SoundArbiter`,
  `MaskedTileLookup`, `PpuDebugViews`, `NesObservation`, `SheetRenderer`, `SpriteAtlas`,
  `ChrTileAtlas`, `NesSpriteRaster`. Everything else not deprecated is stable.
- Snapshot versions: `HarnessSnapshot.version` (`HARNESS_SNAPSHOT_VERSION` = 1) and the
  `NesConsole` snapshot's `version` (`CONSOLE_SNAPSHOT_VERSION` = 1). Snapshots without a
  version (0.9.x and earlier) still restore; a snapshot from a newer engine is refused with
  a RangeError naming both versions. `snapshotVersion(data, current, what)` does the check
  for a game's own formats.
- `STOP_VISIT` and the `VisitResult` type.

**Deprecated** (still exported and working; the note says what to use instead)

- `buildOam`, `OamObject`, `OAM_FLIP_X`, `OAM_FLIP_Y`, `OAM_BEHIND_BACKGROUND` → `SpriteList`.
- `nametableBase`, `tileAddress`, `attributeAddress`, `attributeShift`, `attributePalette`,
  `mergeAttribute`, `metatileWrites`, `NesNametableMemory`, `NTWrite`, `NesVramQueue`,
  `MaskedWrite` → `TileLayer`.
- `NesPaletteRam` → `setPalettes` and the other palette helpers.
- `NesChrRam`, `chrTilePixel`, `spritePatternPixel` → `setTile`, `tilePixel`.

**Breaking**

- `ObjectTable.forEachActive`, `SlotPool.visit` and `SlotPool.visitOwner` stop only when the
  visitor returns `STOP_VISIT`. Returning `false` now continues. In TypeScript a visitor
  that returns a boolean is a type error, so every affected call site is reported by the
  compiler. Migration: `return false` (meant as stop) → `return STOP_VISIT`; a visitor that
  returned another call's boolean by accident → drop the `return`.
- `visitSlotRange` (low level) keeps its old rule and also stops on `STOP_VISIT`.

**Changed**

- Lumen Spire: state over 6,000 frames and golden output identical to 0.9.1. A 0.9.1
  snapshot is kept as a fixture and restores and continues identically.

## 0.9.1

Input by button name instead of by bit. The tape format does not change.

**Added**

- `buttonSet(layout)` (core): names the bits of a controller layout once and reads a
  frame's input by name: `held`, `pressed`, `released` (a tap inside one frame counts as
  both), `anyHeld`, `anyPressed`, `axis(input, negative, positive)`, `bit`, `mask`,
  `namesOf`, and `bindings({ ArrowLeft: 'Left' })` for `InputMapper`. A plain number is
  read as a held mask.
- `NES_PAD` (nes): the standard controller as a button set, and the `NesButtonName` type.

**Changed**

- Lumen Spire reads input and binds keys by name. Its console state over 6,000 frames
  (with presses, releases and in-frame taps) and its golden output are byte-identical.

## 0.9.0

Graphics, palettes and sound channels by name instead of by byte. Every helper also takes
the hardware's byte form, so a game that keeps its tables as bytes can adopt it without
converting them.

**Added**

- `SpriteList`: a frame's sprites at screen positions (`y` is the first line covered; the
  OAM's one-line offset is applied for you), at most 64, refusals counted in `dropped`,
  optional `visible` line range, `commit(ppu)`. `addMeta(x, y, parts, options)` places a
  character made of parts `{ dx, dy, tile, attr? }` around an anchor; flipping mirrors the
  parts around the anchor (8x8 or 8x16) and toggles each part's own flip bits.
- `spriteAttr` / `spriteOptions`: `{ palette, flipX, flipY, behind }` ⇄ the attribute
  byte; `SPRITE_FLIP_X`, `SPRITE_FLIP_Y`, `SPRITE_BEHIND`.
- Tile graphics: `encodeTile` (8 rows of `'0'`-`'3'`/`'.'` or numbers → 16 bytes),
  `decodeTile`, `tilePixel(bytes, offset, x, y)` for tiles in any buffer, `setTile` /
  `readTile` for the PPU's pattern tables.
- Palettes: `setPalettes({ backdrop, background, sprites })`, `setBackdrop`,
  `setBackgroundPalette`, `setSpritePalette`, `paletteIndex`, and
  `writePaletteEntries(ppu, index, colors)` for 0-31 indices.
- `TileLayer.drawBlock(x, y, tiles, palette?)`: metatiles, with one palette or one per
  2x2 quadrant.
- `channelMask(['pulse1', ...])` / `channelNames(mask)` and the `AudioChannel` type.

**Changed**

- Lumen Spire builds its sprites, tiles, palettes and effect channels with these. Its
  console state over 6,000 frames and its golden output are byte-identical to 0.8.0.

## 0.8.0

From a test-only pilot that ran an existing, much larger game through the core replay API.
Its determinism checks passed on every frame; four things in the API did not fit a game
that was not written for it. All four are fixed here.

**Added**

- A run's start can be any plain data, not only a number: `GameModule`, `GameHarness`,
  `InputTape`, `HarnessSnapshot`, `replayHashes`, `RealtimeDriver`, `ReplaySession`,
  `recordBehavior` and `VerifyResult` take a `Start` type parameter (default `number`).
  The field keeps its name, `seed`. `init` receives a copy, so it cannot change the
  recorded start.
- `GameModule.prepare?(start): Promise<void>` for asynchronous loading before the
  synchronous `init`. `prepareGame(game, start)` runs it once per distinct start
  (concurrent calls share one run; a failure is not cached), `isPrepared` reports it, and
  `GameHarness.create` / `ReplaySession.create` prepare and construct. Constructing a
  harness for an unprepared start throws.
- `GameModule.restore` is optional. Without it, `GameHarness.restore` re-simulates the
  snapshot's tape from its start, presenting every frame, and refuses the snapshot if the
  result does not hash the same as its state. `GameHarness.replay(game, output, start,
frames, inputAt)` builds a harness that way. `ReplaySession` records run starts as frame
  numbers for such games and re-simulates to them when a run is watched.
- Tape version 3 (`GENERIC_TAPE_VERSION`, `TapeFileV3`): any plain-data input and start,
  run-length encoded by canonical equality. `encodeTape` writes it when the inputs are not
  all `FrameInput` or the start is not an integer; `decodeTape(data, { input, start })`
  reads it with the game's own validators.

**Changed**

- `encodeTape` still writes version 2 for `FrameInput` tapes with a number seed, byte for
  byte as before. An object with `held` that is not a valid `FrameInput` is still refused.

**Breaking**

- Code that calls `game.restore` through the `GameModule` type must handle it being
  optional (`game.restore?.(...)`). Games that implement it are unaffected.
- A game that declares `prepare` must be prepared before `new GameHarness` /
  `new ReplaySession` / `replayHashes`; use the `create` functions or `await prepareGame`.
  Games without `prepare` are unaffected.

**Docs**

- `docs/PILOT-core-api.md` describes `prepare`, the start, optional `restore` and version 3
  tapes, for running the pilot again.

## 0.7.0

A tile-coordinate API for the background, so a game no longer computes nametable addresses
and attribute bits.

**Added**

- `@retro-engine/nes`: `TileLayer` over a `VirtualPpu`. The four logical nametables are one
  64x60-tile plane (`TILE_COLUMNS`, `TILE_ROWS`), the same plane the scroll addresses.
  `set` / `get`, `setRow` and `setColumn` (crossing nametables, one write per run),
  `fill`, `drawMap`, `addressOf`; palettes per 2x2-tile quadrant with `setPalette`,
  `fillPalette` and `paletteAt`. Coordinates wrap, negative ones included. A table's last
  attribute row has a bottom half with no tiles; it follows the half above, so a filled
  table gets whole attribute bytes. All writes go through `VirtualPpu.write`: the bytes,
  snapshots and hashes are the same as direct writes.

**Example game**

- Lumen Spire draws its tower, HUD, banners and darkness band with `TileLayer` instead of
  nametable addresses. PPU state over 3,000 frames and all golden tapes are byte-identical.

No breaking changes.

## 0.6.0

Lighter at run time and when published.

**Breaking**

- `ReplaySession.hashes` (a `string[]`) is removed. Use `hashAt(index)`, `hashCount` and
  `lastHash`. Hashes are stored as two 32-bit words each.
- Packages no longer ship `src/` or source maps (`sourceMap` and `declarationMap` are off).
  The `dist/` JavaScript is unminified ES2020 and reads almost line for line like the source.

**Changed**

- `GameHarness` records its input tape in an `InputLog`: about 5 bytes a frame for numbers
  and `{ held }` frames, with other frames kept as copies. Reads return copies equal to what
  was recorded, as before.
- `ReplaySession` snapshots a run start without the tape (`snapshot({ tape: false })`); it
  used to copy the whole tape at every run start, which took longer as a session grew.

**Added**

- `@retro-engine/core`: `InputLog`, `HashLog`; `GameHarness.snapshot({ tape: false })`
  (`HarnessSnapshot.tapeStart`), `GameHarness.tapeBytes`, `ReplaySession.recordBytes`.

**Measured**

- Records for a 30-minute session of the example game: 17 MB → 1.8 MB.
- Published packages (packed): core 54 → 22 kB, nes 66 → 25 kB, web 14 → 6 kB.

**Migration**

- `session.hashes[i]` → `session.hashAt(i)`; `session.hashes.length` → `session.hashCount`;
  the last one → `session.lastHash`.

## 0.5.0

Tools for showing what the engine does, built for the example game's "Inside the engine"
panel and usable by any game's debug view.

**Added**

- `@retro-engine/nes`: `PpuDebugViews`: `drawNametables` (the 512x480 scroll plane as
  RGBA), `drawPatternTable` (a CHR table in any of the 8 palettes), `paletteColors`,
  `scrollSegments` (which part of the plane each band of scanlines shows), `spriteBoxes`,
  `spritesPerLine`, plus `PLANE_WIDTH`, `PLANE_HEIGHT` and `SPRITE_LINE_LIMIT`. They read the
  PPU only.
- `@retro-engine/core`: `ReplaySession.replaySpeed` (1-8x; it can change during a replay),
  `playTape(tape, hashes?)` (plays any tape from its seed, e.g. one loaded from a file, and
  compares hashes when given) and `activeHarness` (the replay's harness while one runs).

**Changed**

- `ReplayResult` gains `compared` (frames that had a hash to compare) and `finalHash`.
  Existing fields are unchanged.

No breaking changes.

## 0.4.4

**Fixed**

- `ChipAudioSink`: when the music scheduler ran late (a background tab throttles timers to
  about once a second; a long stall in the foreground does the same), every missed step was
  played at once, about nine notes at the same instant after a 1 s gap. Missed steps are now
  skipped, and the song stays on the clock. A step up to 20 ms late still plays.
- `ChipAudioSink`: the audio context kept running in a hidden tab while the game loop had
  stopped. It is now suspended while the page is hidden and resumed when it is shown
  (`pauseWhenHidden`, default true; `page` to inject the document).
- `ReplaySession.startReplay()` copied the whole input tape: about 76 ms for an hour of play.
  It now reads one frame at a time through `GameHarness.inputAt`, about 0.1 ms.

**Example game**

- Verify progress is shown on the button instead of the `aria-live` result, which made
  screen readers announce every frame's update.

No breaking changes.

## 0.4.3

**Packaging**

- The three packages are MIT licensed (`LICENSE` in each package, `"license": "MIT"`).
- `"private": true` on each package until there is a decision to publish to npm; remove it
  then. `"engines": { "node": ">=20" }`, the version the suites run on.

No code changes.

## 0.4.2

**Fixed**

- `decodeTape` reinterpreted malformed fields instead of refusing them: a commands string
  became one command per character, and an edge direction other than 0/1 became "up". Both
  now throw `RangeError`.
- `decodeTape` had no length limit: one run entry such as `[1e9, 0]` allocated a billion
  frames. Tapes longer than `maxFrames` (option; default `DEFAULT_MAX_TAPE_FRAMES`,
  10,000,000 frames, about 46 hours at 60 Hz) are refused before allocating.
- `validateFrameInput` accepted non-array `edges` / `commands` (a string was iterated by
  character). It now requires arrays.
- `bindInput`: lifting one of two fingers on the same touch button released it. A touch
  button is now held until its last pointer lifts. Focus loss and `flush()` forget every
  pointer.
- `bindInput`: when `setPointerCapture` threw (the pointer was already gone), the press was
  lost. Capture is now best effort and the press always counts.

No breaking changes for valid input. Code that passed malformed frames to
`validateFrameInput` now gets a `RangeError`.

## 0.4.1

**Fixed**

- `bindInput`: unplugging a gamepad while a button is held left that button pressed. A poll
  that finds no gamepad now releases every gamepad id.
- `ChipAudioSink.unlock()` threw when `AudioContext.resume()` returned no Promise (some
  implementations do), losing the key press that triggered it.

**Added**

- `ReplaySession.startVerify()` returns a `VerifyJob`: verification in time slices
  (`job.step(maxMs)`), so a long session can be checked without freezing the page. It covers
  the frames recorded when it starts, and stops at the first divergence. `verify()` is now
  `startVerify().step(Infinity)`, so its results are unchanged.
- `GameHarness.inputAt(index)`: one recorded input, without copying the whole tape.

**Docs**

- README rewritten as the current architecture and API overview; history stays here.

No breaking changes.

## 0.4.0

Generic pieces that both games had to write themselves: Lumen Spire's browser host and
golden test, and the game workspace's open requests for a Web Audio sink and a
cross-version replay format.

**Added**

- `@retro-engine/core`: `encodeTape` / `decodeTape` — versioned, run-length encoded input
  tapes (`TAPE_FORMAT`, `TAPE_VERSION` = 2). `decodeTape` also reads version 1 (held-mask
  number tapes, converted with `framesFromHeldMasks`) and raw `FrameInput` tapes.
- `@retro-engine/core`: `recordBehavior`, `firstBehaviorDifference`, `fnv32` — record one
  observation string per frame for golden tests that do not depend on the state's shape.
- `@retro-engine/core`: `ReplaySession` — live session on `RealtimeDriver` with per-frame
  state hashes, run snapshots, `verify()` and watching the last run.
- `@retro-engine/nes`: `observeNesConsole` — a standard observation: rendered frame hash,
  event names, music and sound effect.
- New package `@retro-engine/web` (depends on core and nes): `ChipAudioSink` (Web Audio
  `AudioSink`; songs and sound effects are data), `bindInput` (keyboard, touch buttons,
  gamepad → `InputMapper`; `STANDARD_GAMEPAD`), `NesCanvas`, `runFrameLoop`.

No breaking changes. All three packages share version 0.4.0.

## 0.3.0

Found while building the example game (`games/lumen-spire`): a host that records a state
hash per frame, or switches to a restored harness for a replay, could not use
`RealtimeDriver` and had to re-implement it on `FixedFrameClock`.

**Added**

- `@retro-engine/core`: `RealtimeDriver` takes an optional fourth argument, `onFrame(events,
harness)`, called after every logic frame. Type `FrameCallback`.
- `@retro-engine/core`: `RealtimeDriver.attach(harness)` switches the driven harness and
  restarts timing, so time spent elsewhere does not run as a burst of frames;
  `RealtimeDriver.current` returns the harness being driven.

No breaking changes.

## 0.2.0

Requested by the game workspace integration (`docs/workspace/ENGINE_REQUIREMENTS.md` and
`docs/ENGINE_STAGE_A_REQUIREMENTS.md` on the game side).

**Breaking**

- `@retro-engine/nes`: removed the deprecated aliases `SpriteAtlas` (use `NesChrTileAtlas`),
  `NativeOamEntry` (use `NesOamEntry`) and `NativeOamBuffer` (use `NesOamBuffer`).

**Added**

- `@retro-engine/core`: `FrameInput` — lossless per-frame input record: `held` (same meaning as
  the old mask), ordered `edges` (keeps taps shorter than a frame), ordered `commands`.
  Helpers: `validateFrameInput`, `frameEdgeMasks`, `framesFromHeldMasks` (exact conversion
  of version-1 mask tapes), `heldMasks`.
- `@retro-engine/core`: `InputMapper.sampleFrame()` and `InputMapper.command()`; the mapper
  records button changes (not raw key changes) in order, including from `releaseAll` and
  `rebind`.
- `@retro-engine/core`: `GameModule`, `GameHarness`, `InputTape`, `HarnessSnapshot`,
  `replayHashes` and `RealtimeDriver` take an `Input` type parameter (default `number`, so
  existing code is unchanged). Recorded inputs are copied, so later mutation by the caller
  cannot alter a tape.
- `@retro-engine/nes`: `VirtualPpu.setScrollSplits()`, `scrollSplits`, `scrollAt()` — per-scanline
  scroll as plain PPU state, included in PPU snapshots. The renderer uses them by default.
- `@retro-engine/nes`: `NesConsole.spriteLimit`, included in console snapshots.

**Compatibility**

- Snapshots from 0.1.0 restore: missing `scrollSplits` means none, missing `spriteLimit`
  means `true`.
- `renderOptions.scanlineScroll` (callback) still works and still overrides splits for a line,
  but it is not snapshotted; state that must survive restore belongs in `setScrollSplits`.
- `NesConsole.renderOptions` no longer accepts `spriteLimit`; set `NesConsole.spriteLimit`.

**Not changed**

- Audio: the `AudioSink` protocol is unchanged. A Web Audio `AudioSink` stays host-owned for
  now; it needs a real browser to verify.

## 0.1.0

First packaged release: the engine as separate packages, an optimization pass and
stage A (virtual hardware, harness).
