// The public API of every package, as one reviewed text file per package: api/<pkg>.api.md.
//
//   node scripts/api-report.mjs          rewrites the reports (one per entry point) (after a deliberate API change)
//   node scripts/api-report.mjs --check  fails if the built API differs from the reports
//
// Each export is listed with its declaration (from the built .d.ts, comments removed) and
// its stability:
//   stable        kept compatible within 1.x; changes need a major version
//   experimental  may change in a minor version; the CHANGELOG says how
//   deprecated    kept for existing games; marked @deprecated with what to use instead
// Stability is per module (STABILITY below); a symbol's own @deprecated tag wins.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = fileURLToPath(new URL('..', import.meta.url));
// [report name, package, entry file in dist, import path]
const ENTRIES = [
  ['core', 'core', 'index', '@rosie-engine/core'],
  ['core-retro', 'core', 'retro', '@rosie-engine/core/retro'],
  ['core-world2d', 'core', 'world2d', '@rosie-engine/core/world2d'],
  ['core-lint', 'core', 'lint', '@rosie-engine/core/lint'],
  ['nes', 'nes', 'index', '@rosie-engine/nes'],
  ['nes-render2d', 'nes', 'render2d', '@rosie-engine/nes/render2d'],
  ['nes-apu', 'nes', 'apu', '@rosie-engine/nes/apu'],
  ['snes', 'snes', 'index', '@rosie-engine/snes'],
  ['snes-render2d', 'snes', 'render2d', '@rosie-engine/snes/render2d'],
  ['snes-dsp', 'snes', 'dsp', '@rosie-engine/snes/dsp'],
  ['web', 'web', 'index', '@rosie-engine/web'],
  ['render2d', 'render2d', 'index', '@rosie-engine/render2d'],
  ['poly', 'poly', 'index', '@rosie-engine/poly'],
  ['poly-audio', 'poly', 'audio', '@rosie-engine/poly/audio'],
  ['poly-console', 'poly', 'console', '@rosie-engine/poly/console'],
  ['quad', 'quad', 'index', '@rosie-engine/quad'],
  ['quad-audio', 'quad', 'audio', '@rosie-engine/quad/audio'],
];

const EXPERIMENTAL = new Set([
  // core (ReplaySession, BehaviorRecorder and SeededRandom became stable after 0.15.0)
  'Animation',
  'LruCache',
  'MusicLoop',
  'SoundArbiter',
  'MaskedTileLookup',
  'RollbackSession', // 0.14.0
  'Box2d', // core/world2d
  'TileMove',
  'PlatformBody',
  'GridMap',
  'Camera2d',
  'CameraShake',
  // nes
  'PpuDebugViews',
  'NesObservation',
  'SheetRenderer',
  'SpriteAtlas',
  'ChrTileAtlas',
  'NesSpriteRaster',
  'NesSpriteEval', // sprite overflow flag
  'NesEmphasis', // greyscale and colour emphasis
  'PpuLineWrites', // register writes from the start of a line
  'NesStageLines', // render2d translation of frames with line writes
  'Apu2A03', // the sound chip's waveforms (nes/apu)
  'ApuTables',
  'ApuChannels',
  'ApuDmc',
  'NesApuSynth',
  'ApuNotes',
  'NesApuPcm',
  'ChrBanks', // CHR ROM bank switching
  'NesAssets',
  // snes (new in 0.14.0; the whole package is experimental: one game so far)
  'SnesColor',
  'SnesConsole',
  'SnesController',
  'SnesDebugViews',
  'SnesObservation',
  'SnesMode7',
  'SnesRenderer',
  'SnesTiles',
  'VirtualSnesAudio',
  'VirtualSnesPpu',
  'SnesRegisters', // split out of VirtualSnesPpu
  'SnesOam',
  'SnesSpriteLine', // split out of SnesRenderer
  'SnesBgLine',
  'SnesLineRegs',
  'SnesColorMath',
  'SnesStageRows', // split out of SnesStage
  'SnesStageTiles',
  'SnesBrr', // the DSP audio path (@rosie-engine/snes/dsp)
  'SnesDsp',
  'SnesDspEnvelope',
  'SnesDspEcho',
  'SnesDspVoice',
  'SnesDspGauss',
  'SnesSong',
  'SnesSequencer',
  'SnesDspSource',
  'SnesBrrEncode',
  'SnesOffsetPerTile',
  'SnesStageOpt',
  // web (new in 0.14.0)
  'BroadcastLink',
  'DebugOverlay',
  'SaveSlots',
  // render2d (the whole package is experimental: one game so far)
  'Image2d',
  'BitmapFont',
  'Stage',
  'Png',
  'AssetPack',
  'AssetBuild',
  'Style',
  'StageGl',
  'GlPlan',
  'GlPrograms',
  'StageFrame',
  'StageOptions',
  'StyleChecker',
  'SoftwareRenderer',
  // poly (new; the whole package is experimental)
  'PolyMath',
  'Framebuffer15',
  'PolyRaster',
  'OrderingTable',
  'Object3D',
  'Geometry',
  'Scene',
  'PolyProjector',
  'PolyRenderer',
  'GridMesh',
  'PixelFont',
  'PolyScreen',
  'PolyTypes',
  'PolySpans',
  'PolyLighting',
  'PolyClip',
  'Draw2d',
  'Animation',
  'RenderTarget',
  'PolyLimits',
  'HardwareCheck',
  'VramLayout',
  'TileLayer2d',
  'BlockAdpcm',
  'SpuEnvelope',
  'SpuSong',
  'SpuSequencer',
  'SpuSeqFile',
  'SpuVabFile',
  'VramImport',
  'VirtualSpu',
  'SpuReverb',
  'SpuMixer',
  'GpuVram',
  'GpuTextures',
  'GpuMask',
  'VirtualGpu',
  'PolyConsole',
  'VramPicture',
  'PolyDivide',
  'SpuPcmSource',
  'PolyImport',
  'VectorGlyphs',
  'VectorFont',
  // quad (new; the whole package is experimental)
  'SpriteBuffer',
  'QuadTypes',
  'QuadLine',
  'QuadRaster',
  'QuadVram',
  'QuadProcessor',
  'QuadObjects',
  'QuadRenderer',
  'QuadBake',
  'ArrayBook',
  'PlaneTypes',
  'PlaneScroll',
  'PlaneRotation',
  'PlaneWindow',
  'PlaneMix',
  'PlaneUnit',
  'PlaneSprites',
  'PlaneFloor',
  'PlaneState',
  'QuadConsole',
  'QuadLimits',
  'SoundWave', // quad/audio
  'SoundEnvelope',
  'SoundLfo',
  'SoundPatch',
  'QuadSound',
  'SoundSequencer',
  'SoundMixer',
  'SoundPcmSource',
  // web
  'PcmStreamSink',
  // single exports of a stable module
  'PcmSource',
]);
// A module's exports, or one export by its name, can be listed in EXPERIMENTAL.
const stabilityOf = (module, deprecated, name) =>
  deprecated
    ? 'deprecated'
    : EXPERIMENTAL.has(module) || EXPERIMENTAL.has(name)
      ? 'experimental'
      : 'stable';

function declarationText(checker, printer, symbol, decl) {
  const sf = decl.getSourceFile();
  if (ts.isVariableDeclaration(decl)) {
    const type = checker.typeToString(
      checker.getTypeOfSymbolAtLocation(symbol, decl),
      undefined,
      ts.TypeFormatFlags.NoTruncation,
    );
    return `const ${symbol.name}: ${type};`;
  }
  // Private members are not API: leave them out so internal changes do not show here.
  return printer
    .printNode(ts.EmitHint.Unspecified, decl, sf)
    .split('\n')
    .filter((line) => !/^\s*private /.test(line))
    .join('\n')
    .trim();
}

function report(pkg, file, importPath) {
  const entry = path.join(root, 'packages', pkg, 'dist', `${file}.d.ts`);
  if (!fs.existsSync(entry)) throw new Error(`${entry} missing: run tsc -b first`);
  const program = ts.createProgram([entry], {
    noEmit: true,
    skipLibCheck: true,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
  });
  const checker = program.getTypeChecker();
  const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });
  const moduleSymbol = checker.getSymbolAtLocation(program.getSourceFile(entry));
  const rows = [];
  for (const exported of checker.getExportsOfModule(moduleSymbol)) {
    const symbol =
      exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
    const decls = symbol.declarations ?? [];
    if (!decls.length) continue;
    const module = path.basename(decls[0].getSourceFile().fileName, '.d.ts');
    const deprecated = symbol.getJsDocTags(checker).some((t) => t.name === 'deprecated');
    const text = decls.map((d) => declarationText(checker, printer, symbol, d)).join('\n');
    rows.push({
      name: exported.name,
      module,
      stability: stabilityOf(module, deprecated, exported.name),
      text,
    });
  }
  rows.sort((a, b) => a.module.localeCompare(b.module) || a.name.localeCompare(b.name));
  const counts = { stable: 0, experimental: 0, deprecated: 0 };
  for (const r of rows) counts[r.stability]++;
  let out = `# ${importPath} public API\n\nGenerated by scripts/api-report.mjs from the built type declarations. Do not edit;\nrun \`npm run api\` after a deliberate API change and review the diff.\n\n`;
  out += `${rows.length} exports: ${counts.stable} stable, ${counts.experimental} experimental, ${counts.deprecated} deprecated.\n`;
  let module = '';
  for (const r of rows) {
    if (r.module !== module) {
      module = r.module;
      out += `\n## ${module}\n`;
    }
    out += `\n### ${r.name} (${r.stability})\n\n\`\`\`ts\n${r.text}\n\`\`\`\n`;
  }
  return out;
}

const check = process.argv.includes('--check');
const dir = path.join(root, 'api');
fs.mkdirSync(dir, { recursive: true });
let changed = [];
for (const [name, pkg, file, importPath] of ENTRIES) {
  const out = path.join(dir, `${name}.api.md`);
  const text = report(pkg, file, importPath);
  const old = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : null;
  if (old === text) continue;
  changed.push(name);
  if (!check) fs.writeFileSync(out, text);
}
if (check && changed.length) {
  console.error(
    `API changed in ${changed.join(', ')}: review it, run \`npm run api\` and add a CHANGELOG entry.`,
  );
  process.exit(1);
}
console.log(
  check ? 'API reports match the build' : `API reports written (${changed.length} changed)`,
);
