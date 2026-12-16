import { Framebuffer15 } from './Framebuffer15.js';
class PolyScreen {
    constructor(width = 320, height = 240) {
        this.width = width;
        this.height = height;
        this.fb = new Framebuffer15(width, height);
        this.rgba = new Uint8ClampedArray(width * height * 4);
    }
    render() {
        return this.fb.toRgba(this.rgba);
    }
}
export { PolyScreen };
