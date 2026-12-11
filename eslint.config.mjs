import tseslint from 'typescript-eslint';
// Built entry: `npm run lint` builds first.
import { DETERMINISM_RULES } from '@rosie-engine/core/lint';

const gameCode = {
  group: ['**/games/**'],
  message: 'Engine packages must not import game code.',
};

// Code length (CLAUDE.md): the hard limits, lines as written, comments included.
const LENGTH_OPTIONS = { skipBlankLines: false, skipComments: false };
const lengthRules = (fn, file) => ({
  'max-lines-per-function': ['error', { max: fn, IIFEs: true, ...LENGTH_OPTIONS }],
  'max-lines': ['error', { max: file, ...LENGTH_OPTIONS }],
});
// Known debt: code that was over the limits when they came in, with its longest function
// and its length then, so it can shrink but never grow. Lower a number when a split lands;
// drop the row once the file is under 100 / 800. [file, longest function, file lines]
const LENGTH_DEBT = [
  ['games/lumen-spire/src/host/inspector.ts', 229, null],
  ['games/saltwind-saga/src/present/battle.ts', 183, null],
  ['games/saltwind-saga/src/present/field.ts', 117, null],
  ['packages/nes/src/StageToNes.ts', 206, null],
  ['packages/render2d/src/GlPlan.ts', 138, null],
  ['packages/render2d/src/Png.ts', 144, null],
  ['packages/render2d/src/SoftwareRenderer.ts', 102, null],
  ['packages/render2d/src/Stage.ts', null, 1041],
  ['packages/render2d/src/Style.ts', 163, null],
  ['packages/render2d/src/StyleChecker.ts', 119, null],
  ['packages/snes/src/SnesRenderer.ts', 114, null],
  ['packages/snes/src/SnesStage.ts', 169, null],
].map(([file, fn, lines]) => ({ files: [file], rules: lengthRules(fn ?? 100, lines ?? 800) }));

export default tseslint.config(
  { ignores: ['**/dist/**', 'node_modules/**', 'coverage/**', 'out/**'] },
  ...tseslint.configs.recommended,
  {
    files: ['packages/*/src/**/*.ts'],
    rules: {
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            gameCode,
            {
              group: ['../../*'],
              message:
                'Relative imports must stay inside the package; import other packages by name.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['packages/core/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: '@rosie-engine/nes', message: 'core must not depend on nes.' },
            { name: '@rosie-engine/snes', message: 'core must not depend on snes.' },
          ],
          patterns: [
            gameCode,
            { group: ['../../*'], message: 'Relative imports must stay inside the package.' },
          ],
        },
      ],
    },
  },
  // Lumen Spire layers: content ← sim ← present ← host (also checked by test/layers.test.mjs).
  {
    files: ['games/lumen-spire/src/content/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['../*', '@rosie-engine/*'], message: 'content is data: no imports.' },
          ],
        },
      ],
    },
  },
  {
    files: ['games/lumen-spire/src/sim/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../present/*', '../host/*', '../game.js', '../index.js'],
              message: 'sim must not depend on present or host.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['games/lumen-spire/src/present/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../host/*', '../game.js', '../index.js'],
              message: 'present must not depend on host.',
            },
          ],
        },
      ],
    },
  },
  // Saltwind Saga layers: content ← sim ← present ← host.
  {
    files: ['games/saltwind-saga/src/content/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['../*', '@rosie-engine/*'], message: 'content is data: no imports.' },
          ],
        },
      ],
    },
  },
  {
    files: ['games/saltwind-saga/src/sim/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../present/*', '../host/*', '../game.js', '../index.js'],
              message: 'sim must not depend on present or host.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['games/saltwind-saga/src/present/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../host/*', '../game.js', '../index.js'],
              message: 'present must not depend on host.',
            },
          ],
        },
      ],
    },
  },
  // Glowmoth Hollow layers: content ← sim ← present ← host.
  {
    files: ['games/glowmoth-hollow/src/content/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['../*', '@rosie-engine/*'], message: 'content is data: no imports.' },
          ],
        },
      ],
    },
  },
  {
    files: ['games/glowmoth-hollow/src/sim/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../present/*', '../host/*', '../game.js', '../index.js'],
              message: 'sim must not depend on present or host.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['games/glowmoth-hollow/src/present/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['../host/*', '../game.js', '../index.js'],
              message: 'present must not depend on host.',
            },
          ],
        },
      ],
    },
  },
  // Determinism: simulation code must give the same result in every engine. The engine's
  // own core, nes, snes and render2d code follows the same rules, except two host-side modules: ReplaySession
  // reads the wall clock on purpose (to spread verification work across frames), and
  // SpriteAtlas creates canvases to draw sprite sheets.
  {
    files: [
      'packages/core/src/**/*.ts',
      'packages/nes/src/**/*.ts',
      'packages/snes/src/**/*.ts',
      'packages/render2d/src/**/*.ts',
      'games/lumen-spire/src/sim/**/*.ts',
      'games/lumen-spire/src/game.ts',
      'games/saltwind-saga/src/sim/**/*.ts',
      'games/saltwind-saga/src/game.ts',
      'games/glowmoth-hollow/src/sim/**/*.ts',
      'games/glowmoth-hollow/src/game.ts',
    ],
    ignores: ['packages/core/src/ReplaySession.ts', 'packages/nes/src/SpriteAtlas.ts'],
    rules: DETERMINISM_RULES,
  },
  // Code length: content data files are exempt; LENGTH_DEBT follows.
  {
    files: ['packages/*/src/**/*.ts', 'games/*/src/**/*.ts'],
    ignores: ['games/*/src/content/**'],
    rules: lengthRules(100, 800),
  },
  ...LENGTH_DEBT,
);
