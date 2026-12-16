// A slot's volume over time, as attenuation: 0 is full, 64 units are 6 dB, and 1023 (96 dB)
// is silence. Four segments, like the hardware's: attack, decay to a level, a slow fade
// while the key is held, and release. A pure function of time, so a note can be heard from
// any point and sounds the same on every engine.
//
// Times are in samples (44,100 a second). The hardware takes rates from tables; the manual
// gives them only as pictures, so this takes the times themselves.
// - attack: from silence to full, fast at first;
// - decay: from full down to `level`;
// - level: 0..31, in steps of 3 dB below full;
// - fade: the time that falling all 96 dB would take, from the decay's end on (0: holds);
// - release: the same, from the moment the key is let go (0: silent at once).

type SoundEnvelope = {
  attack?: number; // default 0
  decay?: number; // default 0
  level?: number; // default 0
  fade?: number; // default 0
  release?: number; // default 2000
};

const SILENT = 1023,
  LEVEL_STEP = 32,
  MAX_TIME = 4410000; // 100 seconds

function checkEnvelope(where: string, e: SoundEnvelope): Required<SoundEnvelope> {
  const { attack = 0, decay = 0, level = 0, fade = 0, release = 2000 } = e,
    full = { attack, decay, level, fade, release };
  for (const [k, v] of Object.entries(full))
    if (!Number.isInteger(v) || v < 0 || v > (k === 'level' ? 31 : MAX_TIME))
      throw new RangeError(`${where}: envelope ${k} ${v}`);
  return full;
}

// With the key held, t samples after it was pressed.
function held(e: Required<SoundEnvelope>, t: number): number {
  if (t < e.attack) {
    const x = Math.trunc(((e.attack - t) * 1024) / e.attack);
    return Math.trunc((x * x * x * SILENT) / (1 << 30));
  }
  const r = t - e.attack,
    floor = e.level * LEVEL_STEP;
  if (r < e.decay) return Math.trunc((floor * r) / e.decay);
  if (!e.fade) return floor;
  return Math.min(SILENT, floor + Math.trunc(((r - e.decay) * 1024) / e.fade));
}

// The attenuation t samples after the key was pressed; `off` is when it was let go.
function attenuation(e: Required<SoundEnvelope>, t: number, off: number | null): number {
  if (off === null || t < off) return held(e, t);
  if (!e.release) return SILENT;
  return Math.min(SILENT, held(e, off) + Math.trunc(((t - off) * 1024) / e.release));
}

// The sample from which the envelope is silent for good (Infinity: never).
function silentFrom(e: Required<SoundEnvelope>, off: number | null): number {
  const fall = (from: number, time: number) => Math.ceil(((SILENT - from) * time) / 1024);
  const alone = e.fade ? e.attack + e.decay + fall(e.level * LEVEL_STEP, e.fade) : Infinity;
  return off === null || off >= alone ? alone : off + fall(held(e, off), e.release);
}

export { SoundEnvelope, SILENT, attenuation, checkEnvelope, silentFrom };
