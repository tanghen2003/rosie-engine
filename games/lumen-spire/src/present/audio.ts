// Game events → virtual APU requests. The host's AudioSink turns those into sound.
import { SfxRequest, VirtualApu, channelMask } from '@rosie-engine/nes';
import { GameEvent } from '../sim/state.js';

// Every effect takes over the first pulse channel; the music keeps the others.
const lead = channelMask(['pulse1']);
const SFX: Record<Exclude<GameEvent['type'], 'start'>, SfxRequest> = {
  jump: { id: 'jump', priority: 1, mask: lead, frames: 8 },
  ember: { id: 'ember', priority: 2, mask: lead, frames: 10 },
  stomp: { id: 'stomp', priority: 3, mask: lead, frames: 10 },
  fall: { id: 'fall', priority: 9, mask: lead, frames: 45 },
};

function playEvents(apu: VirtualApu, events: readonly GameEvent[]) {
  apu.tick();
  for (const e of events) {
    if (e.type === 'start') apu.playMusic('climb');
    else {
      if (e.type === 'fall') apu.stopMusic();
      apu.playSfx(SFX[e.type]);
    }
  }
}

export { SFX, playEvents };
