// Makes one git tag per package for installing the engine straight from GitHub, without a
// registry: `"@rosie-engine/core": "github:tanghen2003/rosie-engine#core-v0.15.0"`.
//
//   node scripts/release-git-tags.mjs            tags the packages in PACKAGES (version of core)
//   node scripts/release-git-tags.mjs --dry-run  builds and prints what it would tag
//
// npm installs a git dependency from the root of the commit it names, so a monorepo package
// cannot be installed from main. For each package this builds `dist/` (tsc -b), then writes
// a commit whose tree is only that package folder (package.json, LICENSE, src/, dist/, bin/
// if any) plus a tsconfig.json that needs no tsconfig.base.json. Its parent is the release
// commit (tag v<version>), so the tag records which source it was built from; main, HEAD
// and the working tree are not touched. In the tagged package.json, the dependencies on the
// other engine packages point at their tags, and `files` adds src/ and tsconfig.json, for
// tools that read the engine's source.
//
// Run it on a checkout whose packages/ and tsconfig.base.json equal the release tag
// v<version> (the release commit, or a later one that changed only other files). It
// creates the tags locally only and prints the command that pushes them. A package that has
// its tag for this release already keeps it, so a package added to PACKAGES later can still
// be tagged for the current release.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const REPO = 'github:tanghen2003/rosie-engine';
// In build order: each one's engine dependencies come before it.
const PACKAGES = ['core', 'render2d', 'nes', 'poly', 'quad'];
const dryRun = process.argv.includes('--dry-run');

const git = (args, env = {}) =>
  execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  }).trim();
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const tagName = (pkg, version) => `${pkg}-v${version}`;

// The release version and commit, after checking that the package sources in the working
// tree equal the release tag v<version>, and the packages that have no tag yet. A tag that
// exists must have been built from the release commit.
function checkRelease() {
  const version = readJson(path.join(root, 'packages/core/package.json')).version;
  const release = `v${version}`;
  if (!git(['tag', '--list', release])) throw Error(`there is no tag ${release}`);
  const sources = [...PACKAGES.map((p) => `packages/${p}`), 'tsconfig.base.json'];
  if (git(['diff', '--name-only', release, '--', ...sources]))
    throw Error(`packages/ or tsconfig.base.json differ from ${release}`);
  const untracked = git(['ls-files', '--others', '--exclude-standard', '--', ...sources]);
  if (untracked) throw Error(`untracked files in the packages: ${untracked}`);
  const commit = git(['rev-parse', `${release}^{commit}`]);
  const missing = [];
  for (const pkg of PACKAGES) {
    const v = readJson(path.join(root, `packages/${pkg}/package.json`)).version;
    if (v !== version) throw Error(`${pkg} is ${v}, core is ${version}`);
    const name = tagName(pkg, version);
    if (!git(['tag', '--list', name])) missing.push(pkg);
    else if (git(['rev-parse', `${name}^{commit}^`]) !== commit)
      throw Error(`tag ${name} exists, but was not built from ${release}`);
    else console.log(`${name} exists: kept`);
  }
  return { version, commit, missing };
}

// The package.json of the tagged package: engine dependencies point at their tags, and the
// published files include the source and the tsconfig.
function taggedManifest(pkg, version) {
  const manifest = readJson(path.join(root, `packages/${pkg}/package.json`));
  for (const name of Object.keys(manifest.dependencies ?? {})) {
    const dep = name.match(/^@rosie-engine\/(.+)$/)?.[1];
    if (!dep) continue;
    if (!PACKAGES.includes(dep)) throw Error(`${pkg} depends on ${name}, which is not tagged`);
    manifest.dependencies[name] = `${REPO}#${tagName(dep, version)}`;
  }
  manifest.files = [...manifest.files, 'src/**/*.ts', 'tsconfig.json'];
  return manifest;
}

// A tsconfig.json that stands alone: the shared base options inlined, the references to the
// sibling packages kept (installed side by side under node_modules/@rosie-engine/).
function taggedTsconfig(pkg) {
  const own = readJson(path.join(root, `packages/${pkg}/tsconfig.json`));
  const base = readJson(path.join(root, 'tsconfig.base.json'));
  const standalone = {
    ...own,
    compilerOptions: { ...base.compilerOptions, ...own.compilerOptions },
  };
  delete standalone.extends;
  return standalone;
}

// Writes the package's tree into a fresh folder and returns it.
function stage(pkg, version) {
  const from = path.join(root, 'packages', pkg);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `rosie-${pkg}-`));
  // Everything in the package folder (src, dist, bin, LICENSE, ...) but build state.
  fs.cpSync(from, dir, {
    recursive: true,
    filter: (f) => !f.endsWith('.tsbuildinfo') && !f.includes(`${path.sep}node_modules`),
  });
  const json = (name, value) =>
    fs.writeFileSync(path.join(dir, name), JSON.stringify(value, null, 2) + '\n');
  json('package.json', taggedManifest(pkg, version));
  json('tsconfig.json', taggedTsconfig(pkg));
  return dir;
}

// Commits the folder as a tree whose parent is the release commit (through a separate
// index, so the checkout is untouched) and tags it.
function tag(pkg, version, release, dir) {
  const index = path.join(dir, '..', `${path.basename(dir)}.index`);
  const env = { GIT_INDEX_FILE: index, GIT_WORK_TREE: dir };
  try {
    git(['add', '--force', '--all', '.'], env);
    const tree = git(['write-tree'], env);
    const message = `${pkg} ${version}: the built package, from ${release.slice(0, 7)}`;
    const commit = git(['commit-tree', tree, '-p', release, '-m', message]);
    git(['tag', '-a', tagName(pkg, version), commit, '-m', `@rosie-engine/${pkg} ${version}`]);
    return commit;
  } finally {
    fs.rmSync(index, { force: true });
  }
}

const { version, commit: release, missing } = checkRelease();
execFileSync(
  process.execPath,
  ['node_modules/typescript/bin/tsc', '-b', ...PACKAGES.map((p) => `packages/${p}`)],
  {
    cwd: root,
    stdio: 'inherit',
  },
);
for (const pkg of missing) {
  const dir = stage(pkg, version);
  try {
    const files = fs.readdirSync(dir, { recursive: true }).length;
    if (dryRun) console.log(`would tag ${tagName(pkg, version)}: ${files} files from ${dir}`);
    else
      console.log(
        `${tagName(pkg, version)} -> ${tag(pkg, version, release, dir)} (${files} files)`,
      );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
if (!dryRun && missing.length)
  console.log(`push with: git push origin ${missing.map((p) => tagName(p, version)).join(' ')}`);
