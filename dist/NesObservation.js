// One golden-test observation of a NesConsole frame, for recordBehavior:
//   <FNV-32 of the rendered RGBA frame>|<event names>|<music track+playing or ->|<sfx id or ->
// The console is rendered here, so call it after `present`.
import { fnv32 } from '@rosie-engine/core';
function observeNesConsole(c, eventNames) {
    const m = c.apu.music;
    return `${fnv32(c.render())}|${eventNames.join(',')}|${m ? m.track + m.playing : '-'}|${c.apu.sfx?.id ?? '-'}`;
}
export { observeNesConsole };
