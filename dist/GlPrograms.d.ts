type GL = WebGL2RenderingContext;
type Program = {
    program: WebGLProgram;
    uniforms: Map<string, WebGLUniformLocation | null>;
};
type Programs = {
    image: Program;
    rect: Program;
    tilemap: Program;
    indexed: Program;
    tilemapIndexed: Program;
    present: Program;
};
type GlContext = {
    generation: number;
    programs: Programs | null;
    redraw: (() => void) | null;
};
declare function contextOf(gl: GL): GlContext;
declare function programsOf(gl: GL): Programs;
declare function uniform(gl: GL, p: Program, name: string): WebGLUniformLocation | null;
export { GL, Program, Programs, GlContext, contextOf, programsOf, uniform };
