/** @deprecated Legacy, kept for existing games; use setPalettes / setBackgroundPalette / setSpritePalette / writePaletteEntries on VirtualPpu. */
class NesPaletteRam {
    constructor(initial = new Uint8Array(32)) {
        this.uploads = 0;
        if (initial.length !== 32)
            throw new RangeError('palette size');
        this.shadow = Uint8Array.from(initial);
        this.visible = this.shadow.slice();
    }
    // Copies shadow to visible on a non-lag frame. Returns whether it uploaded.
    publish(lag = false) {
        if (lag)
            return false;
        this.visible.set(this.shadow);
        this.uploads++;
        return true;
    }
    // System-palette index for a background pixel (0..15, 0 is the backdrop).
    backgroundColor(index) {
        return this.visible[index || 16] & 63;
    }
    // System-palette index for a nonzero sprite pixel.
    spriteColor(attr, index) {
        return this.visible[16 + (attr & 3) * 4 + index] & 63;
    }
    // Stable key of everything that affects background colors.
    backgroundKey() {
        return [this.visible[16], ...this.visible.slice(0, 16)].join(',');
    }
    backgroundRGBA(indices, system, out) {
        const colors = Array.from({ length: 16 }, (_, i) => system[this.backgroundColor(i)]);
        for (let i = 0; i < indices.length; i++) {
            const c = colors[indices[i]], p = i * 4;
            out[p] = c[0];
            out[p + 1] = c[1];
            out[p + 2] = c[2];
            out[p + 3] = 255;
        }
    }
}
// Cycles background palette frames. Each wait() advances a delay counter; when it
// exceeds `delay`, the counter resets, the frame index advances and the frame is
// copied into the shadow at `offset`.
class PaletteCycler {
    constructor(frames, delay, offset = 0) {
        this.delay = delay;
        this.offset = offset;
        this.index = 0;
        this.delayCounter = 0;
        this.advanced = false;
        this.frames = frames.map((f) => Uint8Array.from(f));
    }
    // 0 before the first advance, then 1 + current frame index.
    get variant() {
        return this.advanced ? this.index + 1 : 0;
    }
    wait(shadow, frozen = false) {
        if (frozen || !this.delay || !this.frames.length)
            return false;
        if (++this.delayCounter <= this.delay)
            return false;
        this.delayCounter = 0;
        this.index = (this.index + 1) % this.frames.length;
        shadow.set(this.frames[this.index], this.offset);
        this.advanced = true;
        return true;
    }
    // Writes one entry into the shadow and every frame, so cycling keeps it.
    setEverywhere(shadow, entry, value) {
        shadow[entry] = value;
        for (const f of this.frames)
            if (entry - this.offset >= 0)
                f[entry - this.offset] = value;
    }
}
export { NesPaletteRam, PaletteCycler };
