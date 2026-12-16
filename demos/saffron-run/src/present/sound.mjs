// @ts-check
// The sound of a frame. Like the pictures it only follows the state and its events, so a
// replay sounds the same. Waves, instruments and tunes are loaded once into a QuadSound,
// which the screen keeps in its snapshots; long sounds (the skiff on the sand, the wind) are
// found again among its notes, so nothing has to be remembered here.
import { QuadSound, sineWave } from '@rosie-engine/quad/audio';
import { PATCHES } from '../content/sounds.mjs';
import { TUNES } from '../content/tunes.mjs';
import { SKIFF } from '../content/tuning.mjs';

/** @typedef {import('../sim/state.mjs').State} State */
/** @typedef {import('../sim/step.mjs').GameEvent} GameEvent */
/** @typedef {import('@rosie-engine/poly/audio').SpuSongEvent} SongEvent */

const STEPS = 4; // a quarter note
const DRUMS = ['dum', 'tek', 'riq'];
const DRUM_KEYS = { dum: 34, tek: 70, riq: 60 };
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// Soft noise: each sample leans on the one before, and the end meets the beginning.
function sandWave() {
  const n = 16384,
    data = new Int8Array(n);
  let seed = 7,
    v = 0;
  for (let i = 0; i < n * 2; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    v += (((seed >> 16) & 0xff) - 128 - v) >> 2;
    const at = i % n;
    // The second time round fades out into the first, so the loop has no seam.
    data[at] = i < n ? v : at < 1024 ? (v * (1024 - at) + data[at] * at) >> 10 : data[at];
  }
  return data;
}

/** @param {string} name such as F#4 */
function keyOf(name) {
  const at = NAMES.indexOf(name.slice(0, -1));
  if (at < 0) throw new RangeError(`note ${name}`);
  return at + 12 * (Number(name.slice(-1)) + 1);
}

// One part's text as note events on channel `ch`.
/** @param {import('../content/tunes.mjs').Part} part @param {number} ch @returns {SongEvent[]} */
function partEvents(part, ch) {
  const drum = DRUMS.includes(part.play);
  /** @type {SongEvent[]} */
  const events = [];
  let sounding = -1;
  const steps = part.bars.join(' ').split(' ');
  steps.forEach((step, at) => {
    if (step === '-') return;
    if (sounding >= 0) events.push({ at, ch, type: 'off', key: sounding });
    sounding = -1;
    if (step === '.') return;
    sounding = drum ? 60 : keyOf(step);
    events.push({ at, ch, type: 'on', key: sounding, velocity: step === 'o' ? 60 : 110 });
  });
  if (sounding >= 0) events.push({ at: steps.length, ch, type: 'off', key: sounding });
  return events;
}

/** @param {QuadSound} sound @param {string} name @param {import('../content/tunes.mjs').Tune} tune */
function loadTune(sound, name, tune) {
  const order = { program: 0, control: 1, off: 2, on: 3, bend: 4, tempo: 5 };
  const length = Math.max(...tune.parts.map((p) => p.bars.length)) * 16;
  const events = tune.parts.flatMap((part, ch) => [
    /** @type {SongEvent} */ ({ at: 0, ch, type: 'program', program: ch }),
    /** @type {SongEvent} */ ({ at: 0, ch, type: 'control', control: 7, value: part.volume }),
    ...partEvents(part, ch),
  ]);
  events.sort((a, b) => a.at - b.at || order[a.type] - order[b.type]);
  const bank = Object.fromEntries(
    tune.parts.map(({ play, pan = 0 }, ch) => {
      const key = DRUMS.includes(play)
        ? DRUM_KEYS[/** @type {keyof typeof DRUM_KEYS} */ (play)]
        : undefined;
      return [ch, [{ patch: play, pan, ...(key ? { key } : {}) }]];
    }),
  );
  const tempo = Math.round(60000000 / tune.beats);
  sound.music.load(name, { resolution: STEPS, tempo, events, length }, bank);
}

function makeSound() {
  const sound = new QuadSound();
  sound.load('sine', sineWave());
  sound.load('sand', { data: sandWave(), loop: 'normal' });
  for (const [name, patch] of Object.entries(PATCHES)) sound.define(name, patch);
  for (const [name, tune] of Object.entries(TUNES)) loadTune(sound, name, tune);
  sound.setReverb({ bytes: 48 * 1024, feedback: 92, mix: 60 });
  return sound;
}

// Keeps a long sound at a volume and key: starts it, changes it, or lets it go at 0.
/** @param {QuadSound} sound @param {string} patch @param {number} volume @param {number} key */
function keep(sound, patch, volume, key) {
  const n = sound.state.notes.find((k) => k.patch === patch && k.off === null);
  if (!n) {
    if (volume > 0) sound.play(patch, { volume, key, priority: 1 });
  } else if (volume <= 0) sound.release(n.id);
  else {
    sound.setVolume(n.id, volume);
    sound.setKey(n.id, key);
  }
}

/** @param {QuadSound} sound @param {GameEvent} e */
function playEvent(sound, e) {
  const { music } = sound,
    priority = 2;
  if (e.type === 'start') music.stop();
  else if (e.type === 'go') {
    sound.play('count', { key: 86, priority });
    music.play('trail');
  } else if (e.type === 'gate') {
    sound.play('gate', { key: 74, volume: 96, priority });
    sound.play('gate', { key: 81, volume: 70, priority });
  } else if (e.type === 'lap') sound.play('gate', { key: 86, priority });
  else if (e.type === 'bump') sound.play('bump', { key: 36, priority });
  else if (e.type === 'caught') sound.play('whirl', { key: 57, priority });
  else if (e.type === 'end') music.play(e.done ? 'home' : 'dusk', { loop: false });
}

/** @param {State} s @param {readonly GameEvent[]} events @param {QuadSound} sound */
function soundFrame(s, events, sound) {
  for (const e of events) playEvent(sound, e);
  if (s.phase === 'title' && !sound.music.song) sound.music.play('dawn');
  if (s.phase === 'ready' && s.timer > 0 && s.timer % 50 === 0)
    sound.play('count', { key: 74, priority: 2 });
  const { speed, windy } = s.skiff;
  // Faster is louder and higher.
  keep(sound, 'glide', Math.min(64, speed >> 5), 48 + Math.trunc((speed * 16) / SKIFF.wind));
  keep(sound, 'wind', windy ? 110 : 0, 62);
}

export { makeSound, soundFrame };
