import { SpriteBuffer } from './SpriteBuffer.js';
import { LineOptions, QuadCorners, QuadOptions, QuadPoint, QuadTexture } from './QuadTypes.js';
declare function quad(fb: SpriteBuffer, tex: QuadTexture, corners: QuadCorners, o?: QuadOptions): void;
declare function quadLine(fb: SpriteBuffer, color: number, a: QuadPoint, b: QuadPoint, o?: LineOptions): void;
export { quad, quadLine };
