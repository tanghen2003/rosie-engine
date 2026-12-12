// Game events → virtual APU requests. The host's AudioSink turns those into sound.
//
// The sound driver has one effect voice (the APU's SoundArbiter): a new effect plays only
// if its priority is at least the playing one's, and then cuts it off. While an effect
// plays, the music on the channels it takes (`mask`) is silent. Each request's outcome is
// logged per APU for the hardware panel; the log only describes, nothing reads it back.
// The music runs every video frame, lag frames included, as an NMI sound driver would.
import { SfxRequest, VirtualApu, channelMask } from '@rosie-engine/nes';
import { GameEvent } from '../sim/state.js';

type MusicEvent = 'start' | 'dawn' | 'end';
const pulse1 = channelMask(['pulse1']),
  pulse2 = channelMask(['pulse2']),
  triangle = channelMask(['triangle']),
  noise = channelMask(['noise']);
const SFX: Record<GameEvent['type'], SfxRequest> = {
  jump: { id: 'jump', priority: 1, mask: pulse2, frames: 8 },
  catch: { id: 'catch', priority: 2, mask: pulse2, frames: 9 },
  swarm: { id: 'swarm', priority: 3, mask: pulse2, frames: 24 },
  start: { id: 'start', priority: 4, mask: triangle, frames: 20 },
  dawn: { id: 'dawn', priority: 5, mask: triangle, frames: 36 },
  hit: { id: 'hit', priority: 6, mask: pulse1 | noise, frames: 18 },
  end: { id: 'end', priority: 9, mask: pulse1 | pulse2, frames: 42 },
};
const MUSIC: Record<MusicEvent, string | null> = { start: 'night', dawn: 'dawn', end: null };

// One request's outcome: played on a free voice, played and cut `other` off, or refused
// because `other` (as important or more) was playing.
type SfxOutcome = {
  frame: number;
  id: string;
  result: 'played' | 'replaced' | 'refused';
  other?: string;
};
type SfxLog = { recent: SfxOutcome[]; played: number; replaced: number; refused: number };
const LOG_LENGTH = 8;
const logs = new WeakMap<VirtualApu, SfxLog>();

function sfxLog(apu: VirtualApu): SfxLog {
  let log = logs.get(apu);
  if (!log) logs.set(apu, (log = { recent: [], played: 0, replaced: 0, refused: 0 }));
  return log;
}

function request(apu: VirtualApu, sfx: SfxRequest) {
  const before = apu.sfx?.id;
  const ok = apu.playSfx(sfx);
  const result = !ok ? 'refused' : before ? 'replaced' : 'played';
  const log = sfxLog(apu);
  log[result]++;
  log.recent.unshift({
    frame: apu.frame,
    id: sfx.id,
    result,
    ...(before ? { other: before } : {}),
  });
  log.recent.length = Math.min(log.recent.length, LOG_LENGTH);
}

function playEvents(apu: VirtualApu, events: readonly GameEvent[]) {
  apu.tick();
  for (const e of events) {
    if (e.type in MUSIC) {
      const track = MUSIC[e.type as MusicEvent];
      if (track) apu.playMusic(track);
      else apu.stopMusic();
    }
    request(apu, SFX[e.type]);
  }
}

export { SFX, SfxLog, SfxOutcome, playEvents, sfxLog };
