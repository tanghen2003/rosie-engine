// One golden-test observation of a SnesConsole frame, for recordBehavior, in the same
// format as the NES one:
//   <FNV-32 of the rendered RGBA frame>|<event names>|<music track+playing or ->|<sfx id or ->
// The console is rendered here, so call it after `present`.
import { fnv32 } from '@rosie-engine/core';
import { SnesConsole } from './SnesConsole.js';

function observeSnesConsole(c: SnesConsole, eventNames: readonly string[]): string {
  const m = c.audio.music;
  return `${fnv32(c.render())}|${eventNames.join(',')}|${m ? m.track + m.playing : '-'}|${c.audio.sfx?.id ?? '-'}`;
}

export { observeSnesConsole };
