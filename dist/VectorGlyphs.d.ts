type Point = readonly [number, number];
type StrokeGlyph = {
    readonly advance: number;
    readonly strokes: readonly (readonly Point[])[];
};
declare function arc(cx: number, cy: number, rx: number, ry: number, a0: number, a1: number): Point[];
declare const SANS_STROKES: Readonly<Record<string, StrokeGlyph>>;
export { SANS_STROKES, StrokeGlyph, arc as strokeArc };
