import type { VirtualPpu } from './VirtualPpu.js';
type SpriteOverflowModel = 'hardware' | 'ideal';
declare function nesSpriteOverflow(ppu: VirtualPpu, model?: SpriteOverflowModel): number | null;
export { SpriteOverflowModel, nesSpriteOverflow };
