import { checkEnvelope } from './SoundEnvelope.js';
function checkPatch(name, p, hasWave) {
    if (!Array.isArray(p) || p.length < 1 || p.length > 32)
        throw new RangeError(`patch ${name}: 1 to 32 slots`);
    const slots = p.map((s, i) => checkSlot(`patch ${name} slot ${i}`, s, p.length));
    for (const s of slots)
        if (s.wave !== 'noise' && !hasWave(s.wave))
            throw new RangeError(`patch ${name}: no wave ${s.wave}`);
    if (!slots.some((s) => s.out || s.effect))
        throw new RangeError(`patch ${name} is never heard`);
    return slots;
}
function checkSlot(where, s, count) {
    const whole = (k, v, lo, hi) => {
        if (!Number.isInteger(v) || v < lo || v > hi)
            throw new RangeError(`${where}: ${k} ${v}`);
        return v;
    };
    const { ratio = 1, by, lfo } = s;
    whole('ratio (in 1/64ths)', ratio * 64, 1, 32 * 64);
    const pair = by === undefined ? null : typeof by === 'number' ? [by, by] : by;
    pair?.forEach((b) => whole('by', b, 0, count - 1));
    return {
        wave: s.wave,
        ratio,
        fixed: !!s.fixed,
        level: whole('level', s.level ?? 0, 0, 255),
        envelope: checkEnvelope(where, s.envelope ?? {}),
        by: pair,
        depth: whole('depth', s.depth ?? 9, 0, 15),
        out: whole('out', s.out ?? 7, 0, 7),
        effect: whole('effect', s.effect ?? 0, 0, 7),
        pan: whole('pan', s.pan ?? 0, -15, 15),
        lfo: lfo
            ? {
                rate: whole('lfo rate', lfo.rate, 0, 31),
                pitch: whole('lfo pitch', lfo.pitch ?? 0, 0, 7),
                level: whole('lfo level', lfo.level ?? 0, 0, 7),
            }
            : null,
    };
}
export { checkPatch };
