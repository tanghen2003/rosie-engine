// Math that gives the same result in every JavaScript engine, for use in `step`.
//
// + - * / on numbers, Math.floor/ceil/round/trunc/abs/min/max/sign/imul/fround/clz32 and
// integer operations are exact (IEEE 754 fixes their results). Math.sin, cos, tan, atan2,
// exp, log, pow (and `**`), cbrt and hypot are not: the language lets each engine
// approximate them, so a tape recorded in one browser can diverge in another. Use these
// instead; DETERMINISM_RULES in the core/lint entry point flags the others.
//
// Angles are integers in ANGLE_UNITS per full turn (4096; wraps), counter-clockwise from
// +x with y up, as Math.atan2 measures. Results are fixed-point integers with FIXED_ONE
// (65536) meaning 1.0: multiply, then divide by FIXED_ONE (or shift right by 16).
// No function returns -0.
const ANGLE_UNITS = 4096;
const FIXED_ONE = 65536;
const QUARTER = ANGLE_UNITS / 4;
const EIGHTH = ANGLE_UNITS / 8;
const LIMIT_2_31 = 2147483648;
// sin over a quarter turn, from a Taylor series evaluated with + - * / only, so every
// engine builds the same table. Accurate to well under one fixed-point unit.
function seriesSin(x) {
    const x2 = x * x;
    let term = x, sum = x;
    for (let k = 1; k <= 12; k++) {
        term = (-term * x2) / (2 * k * (2 * k + 1));
        sum += term;
    }
    return sum;
}
const SIN_QUARTER = new Int32Array(QUARTER + 1);
for (let i = 0; i <= QUARTER; i++)
    SIN_QUARTER[i] = Math.round(seriesSin((i / ANGLE_UNITS) * 2 * Math.PI) * FIXED_ONE);
// tan over the first eighth, from the table (integer division, exact).
const TAN_EIGHTH = new Int32Array(EIGHTH + 1);
for (let i = 0; i <= EIGHTH; i++)
    TAN_EIGHTH[i] = Math.round((SIN_QUARTER[i] * FIXED_ONE) / SIN_QUARTER[QUARTER - i]);
function checkInteger(n, what) {
    if (!Number.isSafeInteger(n))
        throw new RangeError(`${what} must be a safe integer: ${n}`);
}
function wrapAngle(angle) {
    checkInteger(angle, 'angle');
    return ((angle % ANGLE_UNITS) + ANGLE_UNITS) % ANGLE_UNITS;
}
// sin(angle) * FIXED_ONE, rounded; -65536..65536.
function fixedSin(angle) {
    const a = wrapAngle(angle);
    const q = Math.floor(a / QUARTER), r = a % QUARTER;
    switch (q) {
        case 0:
            return SIN_QUARTER[r];
        case 1:
            return SIN_QUARTER[QUARTER - r];
        case 2:
            return -SIN_QUARTER[r] | 0; // | 0: never -0
        default:
            return -SIN_QUARTER[QUARTER - r] | 0;
    }
}
function fixedCos(angle) {
    return fixedSin(wrapAngle(angle) + QUARTER);
}
// The angle (0..ANGLE_UNITS-1) of the vector (x, y); (0, 0) gives 0. x and y are integers
// in any common unit (pixels, subpixels), up to 2^31 in size. To one of N directions (N a
// power of two up to ANGLE_UNITS / 2), rounded to the nearest: with s = log2(ANGLE_UNITS / N),
// ((fixedAtan2(y, x) + (1 << (s - 1))) >> s) & (N - 1); for 32 directions s is 7.
function fixedAtan2(y, x) {
    checkInteger(x, 'x');
    checkInteger(y, 'y');
    if (Math.abs(x) > LIMIT_2_31 || Math.abs(y) > LIMIT_2_31)
        throw new RangeError('x and y up to 2^31');
    if (x === 0 && y === 0)
        return 0;
    const ax = Math.abs(x), ay = Math.abs(y);
    const small = Math.min(ax, ay), large = Math.max(ax, ay);
    const ratio = Math.floor((small * FIXED_ONE) / large); // tan of an angle in 0..1/8 turn
    // Largest i with TAN_EIGHTH[i] <= ratio, then the nearer of i and i+1.
    let lo = 0, hi = EIGHTH;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (TAN_EIGHTH[mid] <= ratio)
            lo = mid;
        else
            hi = mid - 1;
    }
    let t = lo;
    if (t < EIGHTH && TAN_EIGHTH[t + 1] - ratio < ratio - TAN_EIGHTH[t])
        t++;
    let a = ay > ax ? QUARTER - t : t; // first quadrant
    if (x < 0)
        a = 2 * QUARTER - a;
    if (y < 0)
        a = ANGLE_UNITS - a;
    return a % ANGLE_UNITS;
}
// Integer square root: the largest r with r * r <= n (n a safe integer >= 0).
function isqrt(n) {
    checkInteger(n, 'n');
    if (n < 0)
        throw new RangeError(`isqrt of ${n}`);
    let r = Math.floor(Math.sqrt(n));
    while (r * r > n)
        r--;
    while ((r + 1) * (r + 1) <= n)
        r++;
    return r;
}
// A vector of `length` (any integer unit) at `angle`, rounded to integers: [x, y].
function fixedVector(angle, length) {
    checkInteger(length, 'length');
    // + 0 turns a -0 from Math.round into 0.
    return [
        Math.round((fixedCos(angle) * length) / FIXED_ONE) + 0,
        Math.round((fixedSin(angle) * length) / FIXED_ONE) + 0,
    ];
}
export { ANGLE_UNITS, FIXED_ONE, fixedSin, fixedCos, fixedAtan2, fixedVector, isqrt, wrapAngle };
