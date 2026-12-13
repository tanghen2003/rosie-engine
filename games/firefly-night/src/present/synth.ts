// Firefly Night's music and effects as sound chip scores, for the "NES synth" switch: the
// same notes as content/sound.ts (which the default chip sink plays as Web Audio voices),
// turned into register writes for NesApuSynth (@rosie-engine/nes/apu).
//
// - Times become video frames at 60 per second; a song step is a whole number of frames
//   (the dawn loop's 0.17 s step becomes 10 frames, so it runs about 2% faster).
// - A note is cut where the next note on its channel starts, as one chip channel plays one
//   note at a time. Effects put their square notes on pulse 1 and 2 in turn.
// - A pitch slide (`to`) becomes a run of 2-frame notes; volumes are scaled to 1..15; noise
//   plays a short period for the music's hat and a long one for effects.
// Sound is not part of the game's state: this changes nothing the replay checks.
import {
  ApuNote,
  ApuNoteChannel,
  NesApuBank,
  NesApuScore,
  scoreFromNotes,
} from '@rosie-engine/nes/apu';
import { SFX, SONGS } from '../content/sound.js';

type Note = (typeof SFX)[string][number];

const FPS = 60;
const MUSIC_CHANNELS: ApuNoteChannel[] = ['pulse1', 'pulse2', 'triangle', 'noise'];
const SLIDE_STEP = 2; // frames per note of a pitch slide

const midi = (hz: number) => Math.round(69 + 12 * Math.log2(hz / 440));
const level = (v: number) => Math.min(15, Math.max(1, Math.round(v * 180)));
const frames = (s: number) => Math.max(1, Math.round(s * FPS));

// The chip notes for one note starting at `frame` on `channel`.
function chipNotes(n: Note, channel: ApuNoteChannel, frame: number, noise: number): ApuNote[] {
  const start = frame + Math.round((n.at ?? 0) * FPS),
    len = frames(n.duration),
    volume = level(n.volume);
  if (channel === 'noise') return [{ channel, frame: start, frames: len, pitch: noise, volume }];
  const from = n.freq ?? 440;
  if (n.to === undefined)
    return [{ channel, frame: start, frames: len, pitch: midi(from), volume }];
  const out: ApuNote[] = [];
  for (let f = 0; f < len; f += SLIDE_STEP) {
    const hz = from + ((n.to - from) * f) / len;
    out.push({
      channel,
      frame: start + f,
      frames: Math.min(SLIDE_STEP, len - f),
      pitch: midi(hz),
      volume,
    });
  }
  return out;
}

// Cuts each note where the next one on its channel starts.
function oneAtATime(notes: ApuNote[]): ApuNote[] {
  const sorted = [...notes].sort((a, b) => a.frame - b.frame);
  return sorted.map((n, i) => {
    const next = sorted.slice(i + 1).find((m) => m.channel === n.channel && m.frame > n.frame);
    return next ? { ...n, frames: Math.min(n.frames, next.frame - n.frame) } : n;
  });
}

function songScore(song: (typeof SONGS)['night']): NesApuScore {
  const step = frames(song.stepSeconds),
    total = song.steps * step,
    notes: ApuNote[] = [];
  for (let i = 0; i < song.steps; i++)
    for (const n of song.notesAt(i))
      notes.push(...chipNotes(n, MUSIC_CHANNELS[n.channel ?? 0]!, i * step, 3));
  const inside = oneAtATime(notes).map((n) => ({
    ...n,
    frames: Math.min(n.frames, total - n.frame),
  }));
  return scoreFromNotes(inside, { frames: total, loop: 0 });
}

function sfxScore(notes: readonly Note[]): NesApuScore {
  let square = 0;
  const out: ApuNote[] = [];
  for (const n of notes) {
    const channel: ApuNoteChannel =
      n.wave === 'noise'
        ? 'noise'
        : n.wave === 'triangle'
          ? 'triangle'
          : square++ % 2
            ? 'pulse2'
            : 'pulse1';
    out.push(...chipNotes(n, channel, 0, 10));
  }
  const end = Math.max(...out.map((n) => n.frame + n.frames));
  return scoreFromNotes(oneAtATime(out), { frames: end });
}

// The bank NesApuSynth plays: the game's songs and effects under the same names.
function synthBank(): NesApuBank {
  const songs: Record<string, NesApuScore> = {},
    sfx: Record<string, NesApuScore> = {};
  for (const [id, song] of Object.entries(SONGS)) songs[id] = songScore(song);
  for (const [id, notes] of Object.entries(SFX)) sfx[id] = sfxScore(notes);
  return { songs, sfx };
}

export { synthBank };
