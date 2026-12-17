type PolyVertex = {
    x: number;
    y: number;
    r: number;
    g: number;
    b: number;
    u: number;
    v: number;
    fr?: number;
    fg?: number;
    fb?: number;
};
type PolyTexture = {
    w: number;
    h: number;
    shift: number;
    ox?: number;
    oy?: number;
    depth?: 4 | 8 | 15;
    texels: Uint8Array | Uint16Array;
    clut: Uint16Array;
    vram?: {
        x: number;
        y: number;
        clutX: number;
        clutY: number;
    };
};
type PolyMode = 'flat' | 'gouraud' | 'texture' | 'texture-shaded' | 'texture-fog' | 'blend' | 'add' | 'subtract' | 'quarter';
type SemiMode = 'blend' | 'add' | 'subtract' | 'quarter';
type GpuHooks = {
    texture(tex: PolyTexture): PolyTexture;
    area(x0: number, y0: number, x1: number, y1: number): void;
    fill(x0: number, y0: number, x1: number, y1: number): void;
};
export { PolyVertex, PolyTexture, PolyMode, SemiMode, GpuHooks };
