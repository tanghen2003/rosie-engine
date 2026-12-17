import { snapshotVersion } from '@rosie-engine/core';
import { VramLayout } from '../VramLayout.js';
import { VirtualGpu } from './VirtualGpu.js';
const CONSOLE_SNAPSHOT_VERSION = 1;
class PolyConsole {
    constructor(o = {}) {
        this.gpu = new VirtualGpu();
        this.next = 0;
        this.width = o.width ?? 320;
        this.height = o.height ?? 240;
        this.keepPictures = !!o.keepPictures;
        this.pictures = new VramLayout()
            .framebuffers(this.width, this.height, { double: !!o.double })
            .map(([x, y]) => ({ x, y, w: this.width, h: this.height }));
        const p = this.pictures[0];
        this.gpu.setDisplay(p.x, p.y, p.w, p.h);
    }
    // A VramLayout with the pictures reserved, to place this game's textures.
    layout() {
        const l = new VramLayout();
        l.framebuffers(this.width, this.height, { double: this.pictures.length > 1 });
        return l;
    }
    // Opens the next picture for drawing.
    begin() {
        const p = this.pictures[this.next];
        return this.gpu.begin(p.x, p.y, p.w, p.h);
    }
    // Closes the picture and shows it.
    end() {
        const p = this.pictures[this.next];
        this.gpu.end();
        this.gpu.setDisplay(p.x, p.y, p.w, p.h);
        this.next = (this.next + 1) % this.pictures.length;
    }
    render() {
        return this.gpu.picture();
    }
    snapshot() {
        return {
            version: CONSOLE_SNAPSHOT_VERSION,
            gpu: this.gpu.snapshot(this.keepPictures ? [] : this.pictures),
            next: this.next,
        };
    }
    restore(data) {
        snapshotVersion(data, CONSOLE_SNAPSHOT_VERSION, 'poly console');
        const s = data;
        if (!Number.isInteger(s.next) || s.next < 0 || s.next >= this.pictures.length)
            throw new RangeError(`poly console snapshot picture ${String(s.next)}`);
        this.gpu.restore(s.gpu);
        this.next = s.next;
    }
}
export { PolyConsole };
