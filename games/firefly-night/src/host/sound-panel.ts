// The sound part of the hardware panel: who has each APU channel this frame (the music or
// the one effect voice), and what happened to the last effect requests (played, cut off
// the one playing, or refused by priority). Read-only.
import { NES_AUDIO_CHANNELS, VirtualApu } from '@rosie-engine/nes';
import { SfxOutcome, sfxLog } from '../present/audio.js';

const SHOWN = ['pulse1', 'pulse2', 'triangle', 'noise'] as const;
const NAMES: Record<(typeof SHOWN)[number], string> = {
  pulse1: 'Pulse 1 (tune)',
  pulse2: 'Pulse 2 (chords)',
  triangle: 'Triangle (bass)',
  noise: 'Noise (beat)',
};

type SoundElements = { channels: HTMLElement; log: HTMLElement; totals: HTMLElement };

function channelRows(apu: VirtualApu): string[] {
  const muted = apu.mutedChannels;
  return SHOWN.map((name) => {
    const bit = 1 << NES_AUDIO_CHANNELS.indexOf(name);
    const owner =
      muted & bit
        ? `effect: ${apu.sfx!.id}`
        : apu.music?.playing
          ? `music (${apu.music.track})`
          : 'silent';
    return `${NAMES[name].padEnd(17)} ${owner}`;
  });
}

function outcomeText(o: SfxOutcome): string {
  if (o.result === 'played') return `${o.id}: played`;
  if (o.result === 'replaced') return `${o.id}: played, cut off ${o.other}`;
  return `${o.id}: refused (${o.other} playing)`;
}

function createSoundPanel(el: SoundElements) {
  return {
    update(apu: VirtualApu) {
      el.channels.textContent = channelRows(apu).join('\n');
      const log = sfxLog(apu);
      el.log.replaceChildren(
        ...log.recent.map((o) => {
          const li = document.createElement('li');
          li.textContent = outcomeText(o);
          li.className = o.result;
          return li;
        }),
      );
      el.totals.textContent = `Played ${log.played} · cut off another ${log.replaced} · refused ${log.refused}`;
    },
  };
}

export { createSoundPanel };
