// @rosie-engine/core/lint: ESLint rules for a game's simulation code (`init`, `step`,
// `snapshot`, `restore` and what they call), so non-determinism is caught when the code is
// written instead of when a replay diverges. Plain data: this entry has no dependencies.
//
//   // eslint.config.mjs
//   import { DETERMINISM_RULES } from '@rosie-engine/core/lint';
//   export default [{ files: ['src/sim/**/*.ts'], rules: DETERMINISM_RULES }];
//
// Flags: Math.random, clocks (Date, performance, timers, requestAnimationFrame), I/O and
// storage globals, and the Math functions each engine may approximate differently
// (Math.sin ... Math.pow and the `**` operator). Use the engine's seeded generators and
// fixedSin / fixedCos / fixedAtan2 / isqrt instead.
const APPROXIMATED_MATH = [
    'sin',
    'cos',
    'tan',
    'asin',
    'acos',
    'atan',
    'atan2',
    'sinh',
    'cosh',
    'tanh',
    'asinh',
    'acosh',
    'atanh',
    'exp',
    'expm1',
    'log',
    'log1p',
    'log2',
    'log10',
    'pow',
    'cbrt',
    'hypot',
];
const NON_DETERMINISTIC_GLOBALS = [
    'Date',
    'performance',
    'crypto',
    'setTimeout',
    'setInterval',
    'requestAnimationFrame',
    'fetch',
    'localStorage',
    'sessionStorage',
    'navigator',
    'document',
    'window',
];
const mathMessage = 'May differ between JavaScript engines, so replays can diverge: use fixedSin / fixedCos / fixedAtan2 / isqrt from @rosie-engine/core.';
const DETERMINISM_RULES = {
    'no-restricted-properties': [
        'error',
        {
            object: 'Math',
            property: 'random',
            message: 'Not replayable: use a generator seeded from the run start, kept in the state.',
        },
        ...APPROXIMATED_MATH.map((property) => ({ object: 'Math', property, message: mathMessage })),
    ],
    'no-restricted-globals': [
        'error',
        ...NON_DETERMINISTIC_GLOBALS.map((name) => ({
            name,
            message: `${name} is outside the simulation: the result must depend only on the state and the frame's input.`,
        })),
    ],
    'no-restricted-syntax': [
        'error',
        {
            selector: "BinaryExpression[operator='**'], AssignmentExpression[operator='**=']",
            message: `\`**\` is Math.pow: ${mathMessage} For integer powers, multiply.`,
        },
    ],
};
export { DETERMINISM_RULES, APPROXIMATED_MATH, NON_DETERMINISTIC_GLOBALS };
