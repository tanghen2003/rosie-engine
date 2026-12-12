// Game events → virtual APU requests. The host's AudioSink turns those into sound.
import { SfxRequest, VirtualApu, channelMask } from '@rosie-engine/nes';
import { GameEvent } from '../sim/state.js';

// Every effect takes over the first pulse channel.
const lead = channelMask(['pulse1']);
const SFX: Record<GameEvent['type'], SfxRequest> = {
  jump: { id: 'jump', priority: 1, mask: lead, frames: 8 },
  catch: { id: 'catch', priority: 2, mask: lead, frames: 9 },
  start: { id: 'start', priority: 3, mask: lead, frames: 20 },
  swarm: { id: 'swarm', priority: 3, mask: lead, frames: 24 },
  dawn: { id: 'dawn', priority: 5, mask: lead, frames: 36 },
  hit: { id: 'hit', priority: 6, mask: lead, frames: 18 },
  end: { id: 'end', priority: 9, mask: lead, frames: 42 },
};

function playEvents(apu: VirtualApu, events: readonly GameEvent[]) {
  apu.tick();
  for (const e of events) apu.playSfx(SFX[e.type]);
}

export { SFX, playEvents };
