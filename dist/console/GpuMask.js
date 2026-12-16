class GpuMask {
    constructor(fb) {
        this.fb = fb;
        this.check = false;
        this.set = false;
        this.count = 0;
        // The rectangle of the primitive being drawn (x1 0: none), and the colors of its masked
        // pixels, to put back.
        this.x0 = 0;
        this.y0 = 0;
        this.x1 = 0;
        this.y1 = 0;
        this.kept = [];
        this.bits = new Uint8Array(fb.width * fb.height);
    }
    // A primitive is about to draw inside x0..x1, y0..y1 (ends exclusive).
    area(x0, y0, x1, y1) {
        this.flush();
        if (!this.check && !this.set && this.count === 0)
            return;
        const fb = this.fb;
        x0 = Math.max(x0, fb.cx0);
        y0 = Math.max(y0, fb.cy0);
        x1 = Math.min(x1, fb.cx1);
        y1 = Math.min(y1, fb.cy1);
        if (x0 >= x1 || y0 >= y1)
            return;
        [this.x0, this.y0, this.x1, this.y1] = [x0, y0, x1, y1];
        const p = fb.pixels, W = fb.width;
        for (let y = y0; y < y1; y++)
            for (let i = y * W + x0; i < y * W + x1; i++) {
                if (this.check && this.bits[i])
                    this.kept.push(i, p[i]);
                p[i] = p[i] | 0x8000;
            }
    }
    // Settles the primitive drawn since area().
    flush() {
        if (this.x1 === 0)
            return;
        const p = this.fb.pixels, W = this.fb.width, b = this.bits, on = this.set ? 1 : 0;
        for (let y = this.y0; y < this.y1; y++)
            for (let i = y * W + this.x0; i < y * W + this.x1; i++) {
                const c = p[i];
                if (c & 0x8000)
                    p[i] = c & 0x7fff;
                else if (b[i] !== on) {
                    this.count += on - b[i];
                    b[i] = on;
                }
            }
        const k = this.kept;
        for (let j = 0; j < k.length; j += 2) {
            p[k[j]] = k[j + 1];
            if (!b[k[j]])
                this.count++;
            b[k[j]] = 1;
        }
        k.length = 0;
        this.x1 = 0;
    }
    // A fill or clear is about to write x0..x1, y0..y1: the bits there clear.
    fill(x0, y0, x1, y1) {
        this.flush();
        if (this.count === 0)
            return;
        const W = this.fb.width;
        x0 = Math.max(0, x0);
        x1 = Math.min(this.fb.width, x1);
        for (let y = Math.max(0, y0); y < Math.min(this.fb.height, y1); y++)
            for (let i = y * W + x0; i < y * W + x1; i++) {
                this.count -= this.bits[i];
                this.bits[i] = 0;
            }
    }
    // Loads the bits from VRAM units (bit 15), for the picture being checked out.
    load(units, at, stride) {
        const { width: w, height: h } = this.fb;
        this.count = 0;
        for (let y = 0; y < h; y++)
            for (let x = 0; x < w; x++) {
                const v = units[at + y * stride + x] >> 15;
                this.bits[y * w + x] = v;
                this.count += v;
            }
    }
}
export { GpuMask };
