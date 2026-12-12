// StageGl: draws a Stage's frames with WebGL2 instead of the software renderer. For big
// pictures and many images; the game, its Stage and its state are unchanged.
//
//   const gl = StageGl.create(canvas);          // null without WebGL2: keep ConsoleCanvas
//   ...each frame, after present: gl.draw(session.output);
//
// The GPU does not promise the software renderer's exact pixels (rotation, scaling and
// blending round differently), so golden picture tests stay on the software renderer; the
// state, replays and hashes do not depend on the backend. Plain images, tilemaps, rects,
// lines and clipping come out the same; blends can differ by one level per channel. The
// palette rule is applied when the picture is shown, with the software renderer's rule.
// Style reports (stage.violations) come from the software renderer only.
//
// Frames with paletteLines are drawn by the software renderer and shown through the GPU
// (StageFrame.software): exact, and as fast as software. Per-line scroll and
// lineBackground are drawn on the GPU.
//
// Images and tile maps are uploaded the first time they are drawn: call refresh(image or
// map) after changing one (setTile, Image2d.set, writing pixels). Palettes need nothing:
// a changed palette is uploaded again when next drawn.
//
// Make one StageGl for the game's canvas and keep it. The shader programs are compiled
// once per WebGL context and shared by every StageGl on it, but a new canvas is a new
// context: compiling (and the driver's work on first use) costs again, a visible stall.
import { Image2d, IndexedImage, TileMap } from './Image2d.js';
import { Clip, Stage } from './Stage.js';
import { GlOp, IMAGE_FLOATS, RECT_FLOATS, planFrame } from './GlPlan.js';

type GL = WebGL2RenderingContext;

const HEAD = '#version 300 es\nprecision highp float;precision highp int;\n';
const QUAD_VS = `${HEAD}
layout(location=0) in vec2 corner;
uniform vec2 screen;
vec4 place(vec2 p){return vec4(p.x/screen.x*2.0-1.0,1.0-p.y/screen.y*2.0,0.0,1.0);}`;

const IMAGE_VS = `${QUAD_VS}
layout(location=1) in vec4 a0; // x y w h
layout(location=2) in vec4 a1; // sx sy flipX flipY
layout(location=3) in vec4 a2; // cos sin scale alpha
layout(location=4) in vec4 a3; // tint
uniform vec2 texSize;
out vec2 uv;out float alpha;out vec3 tint;flat out int offset;
void main(){
  vec2 size=a0.zw,local=(corner-0.5)*size;
  vec2 d=vec2(local.x*a2.x-local.y*a2.y,local.x*a2.y+local.y*a2.x)*a2.z;
  gl_Position=place(a0.xy+size*0.5+d);
  vec2 t=corner;if(a1.z>0.5)t.x=1.0-t.x;if(a1.w>0.5)t.y=1.0-t.y;
  uv=(a1.xy+t*size)/texSize;alpha=a2.w;tint=a3.xyz;offset=int(a3.w);
}`;
const IMAGE_FS = `${HEAD}
in vec2 uv;in float alpha;in vec3 tint;uniform sampler2D img;out vec4 o;
// The software renderer's integer steps: tint scales a channel by (tint + 1) / 256 rounding
// down, and the blend weight is ((a + (a >> 7)) * alpha16) >> 4 out of 256.
void main(){
  vec4 t=texture(img,uv);if(t.a==0.0)discard;
  vec3 c=floor(floor(t.rgb*255.0+0.5)*tint/256.0)/255.0;
  int a=int(t.a*255.0+0.5);
  o=vec4(c,float(((a+(a>>7))*int(alpha))>>4)/256.0);
}`;

// Indexed images: the index, past the limit wrapped, picks a palette colour from offset on.
const INDEXED_FS = `${HEAD}
in vec2 uv;in float alpha;in vec3 tint;flat in int offset;
uniform highp usampler2D img;uniform sampler2D pal;uniform vec2 texSize;uniform int limit,tz;
out vec4 o;
void main(){
  int k=int(texelFetch(img,ivec2(floor(uv*texSize)),0).r);k=k-k/limit*limit;
  if(k==0&&tz==1)discard;
  vec4 t=texelFetch(pal,ivec2((offset+k)&255,0),0);if(t.a==0.0)discard;
  vec3 c=floor(floor(t.rgb*255.0+0.5)*tint/256.0)/255.0;
  int a=int(t.a*255.0+0.5);
  o=vec4(c,float(((a+(a>>7))*int(alpha))>>4)/256.0);
}`;

const RECT_VS = `${QUAD_VS}
layout(location=1) in vec4 a0; // x y w h
layout(location=2) in vec4 a1; // r g b alpha
out vec4 color;
void main(){gl_Position=place(a0.xy+corner*a0.zw);color=a1;}`;
const RECT_FS = `${HEAD}in vec4 color;out vec4 o;void main(){o=color;}`;

const FULL_VS = `${HEAD}
layout(location=0) in vec2 corner;out vec2 v;
void main(){v=corner;gl_Position=vec4(corner*2.0-1.0,0.0,1.0);}`;
// Tilemaps: the map holds tile | attributes << 16. Cells are filtered by the front bit,
// flipped, and for indexed tilesets coloured through the palette.
const tilemapFs = (indexed: boolean) => `${HEAD}
uniform highp usampler2D map;uniform ${indexed ? 'highp usampler2D' : 'sampler2D'} tiles;
uniform ivec2 scroll,mapSize;uniform int size,columns,count,cells;uniform ivec2 wrap;
uniform float screenW,screenH;
uniform sampler2D pal;uniform int offset,psize,pcount,limit,tz;
uniform highp isampler2D lines;uniform int useLines;
uniform int affine,outside,flipH,useRows;uniform ivec4 mat;uniform ivec2 center,aflip;
uniform highp isampler2D rows;
out vec4 o;
int fmod(int a,int b){return a-b*int(floor(float(a)/float(b)));}
void main(){
  ivec2 p=ivec2(int(gl_FragCoord.x),int(screenH-gl_FragCoord.y));
  ivec2 pw=mapSize*size,sc=scroll;
  if(useLines==1)sc+=texelFetch(lines,ivec2(0,p.y),0).rg;
  ivec2 w;int forced=0;
  if(affine==1){
    // The software renderer's (and the SNES's Mode 7) integer steps.
    ivec4 M=useRows==1?texelFetch(rows,ivec2(0,p.y),0):mat;
    int hx=sc.x-center.x,vy=sc.y-center.y;
    int sy=aflip.y==1?flipH-1-p.y:p.y,sx=aflip.x==1?int(screenW)-1-p.x:p.x;
    int bx=((M.x*hx)&~63)+((M.y*vy)&~63)+((M.y*sy)&~63)+(center.x<<8);
    int by=((M.z*hx)&~63)+((M.w*vy)&~63)+((M.w*sy)&~63)+(center.y<<8);
    w=ivec2((bx+M.x*sx)>>8,(by+M.z*sx)>>8);
    if(w.x<0||w.y<0||w.x>=pw.x||w.y>=pw.y){
      if(outside==0)discard;
      if(outside>0){forced=outside;w=ivec2(fmod(w.x,size),fmod(w.y,size));}
      else w=ivec2(fmod(w.x,pw.x),fmod(w.y,pw.y));
    }
  }else{
    w=p+sc;
    if(wrap.x==1)w.x=fmod(w.x,pw.x);else if(w.x<0||w.x>=pw.x)discard;
    if(wrap.y==1)w.y=fmod(w.y,pw.y);else if(w.y<0||w.y>=pw.y)discard;
  }
  int id,a;
  if(forced>0){id=forced;a=0;}
  else{uint v=texelFetch(map,w/size,0).r;id=int(v&0xffffu);a=int(v>>16);}
  if(id==0||id>count)discard;
  if((cells==1&&(a&64)!=0)||(cells==2&&(a&64)==0))discard;
  int lx=w.x-w.x/size*size,ly=w.y-w.y/size*size;
  if((a&16)!=0)lx=size-1-lx;
  if((a&32)!=0)ly=size-1-ly;
  int t=id-1;
  ivec2 at=ivec2((t-t/columns*columns)*size+lx,(t/columns)*size+ly);
${
  indexed
    ? `  int k=int(texelFetch(tiles,at,0).r);k=k-k/limit*limit;
  if(k==0&&tz==1)discard;
  int pn=a&15,run=pcount>0?((offset/psize+pn)-(offset/psize+pn)/pcount*pcount)*psize:offset+pn*psize;
  vec4 c=texelFetch(pal,ivec2((run+k)&255,0),0);`
    : '  vec4 c=texelFetch(tiles,at,0);'
}
  if(c.a==0.0)discard;o=c;
}`;
const PRESENT_FS = `${HEAD}
in vec2 v;uniform sampler2D pic;uniform sampler2D pal;uniform int mode,count;out vec4 o;
void main(){
  vec4 c=texture(pic,v);
  if(mode==1){
    // The nearest palette colour by squared RGB distance, ties to the earlier colour: the
    // software renderer's rule, in integers.
    ivec3 p=ivec3(floor(c.rgb*255.0+0.5));
    int best=0x7fffffff;vec4 pick=c;
    for(int i=0;i<count;i++){
      vec4 q=texelFetch(pal,ivec2(i,0),0);
      ivec3 d=ivec3(floor(q.rgb*255.0+0.5))-p;
      int e=d.r*d.r+d.g*d.g+d.b*d.b;
      if(e<best){best=e;pick=q;}
    }
    c=pick;
  }else if(mode==2){
    vec3 q=floor((floor(c.rgb*255.0+0.5)*31.0+127.0)/255.0);
    c.rgb=(q*8.0+floor(q/4.0))/255.0;
  }
  o=vec4(c.rgb,1.0);
}`;

type Program = { program: WebGLProgram; uniforms: Map<string, WebGLUniformLocation | null> };

function compile(gl: GL, vs: string, fs: string): Program {
  const program = gl.createProgram()!;
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS))
      throw new Error(`StageGl shader: ${gl.getShaderInfoLog(sh) ?? 'does not compile'}`);
    gl.attachShader(program, sh);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw new Error(`StageGl program: ${gl.getProgramInfoLog(program) ?? 'does not link'}`);
  return { program, uniforms: new Map() };
}
// The compiled programs of a WebGL context, shared by every StageGl on it: a StageGl made
// again on the same canvas (a new session, a new level) does not compile them again.
type Programs = {
  image: Program;
  rect: Program;
  tilemap: Program;
  indexed: Program;
  tilemapIndexed: Program;
  present: Program;
};
const programsOf = new WeakMap<GL, Programs>();
function programs(gl: GL): Programs {
  let p = programsOf.get(gl);
  if (!p)
    programsOf.set(
      gl,
      (p = {
        image: compile(gl, IMAGE_VS, IMAGE_FS),
        rect: compile(gl, RECT_VS, RECT_FS),
        tilemap: compile(gl, FULL_VS, tilemapFs(false)),
        indexed: compile(gl, IMAGE_VS, INDEXED_FS),
        tilemapIndexed: compile(gl, FULL_VS, tilemapFs(true)),
        present: compile(gl, FULL_VS, PRESENT_FS),
      }),
    );
  return p;
}

function uniform(gl: GL, p: Program, name: string): WebGLUniformLocation | null {
  if (!p.uniforms.has(name)) p.uniforms.set(name, gl.getUniformLocation(p.program, name));
  return p.uniforms.get(name)!;
}

class StageGl {
  private readonly image: Program;
  private readonly indexed: Program;
  private readonly tilemapIndexed: Program;
  private readonly rect: Program;
  private readonly tilemap: Program;
  private readonly present: Program;
  private readonly quad: WebGLBuffer;
  private readonly instances: WebGLBuffer;
  private readonly imageVao: WebGLVertexArrayObject;
  private readonly rectVao: WebGLVertexArrayObject;
  private readonly fullVao: WebGLVertexArrayObject;
  private textures = new WeakMap<Image2d | IndexedImage, WebGLTexture>();
  // Palette colours (a Palette's snapshot) as 256x1 textures; those not drawn in a frame
  // are freed after it.
  private palettes = new Map<Uint32Array, WebGLTexture>();
  private palettesUsed = new Set<Uint32Array>();
  // Textures made for one frame (per-line scroll), freed after it.
  private frameTextures: WebGLTexture[] = [];
  private maps = new WeakMap<TileMap, WebGLTexture>();
  private target: { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number } | null = null;
  private palette: { key: readonly number[]; tex: WebGLTexture } | null = null;
  private last: { w: number; h: number; palette: readonly number[] | 'bgr555' | null } | null =
    null;

  // A renderer on a WebGL2 canvas, or null when the browser has no WebGL2.
  static create(canvas: HTMLCanvasElement | OffscreenCanvas): StageGl | null {
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: false,
      depth: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true,
    }) as GL | null;
    return gl ? new StageGl(gl) : null;
  }

  constructor(readonly gl: GL) {
    ({
      image: this.image,
      rect: this.rect,
      tilemap: this.tilemap,
      indexed: this.indexed,
      tilemapIndexed: this.tilemapIndexed,
      present: this.present,
    } = programs(gl));
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.instances = gl.createBuffer()!;
    const vao = (attribs: number) => {
      const v = gl.createVertexArray()!;
      gl.bindVertexArray(v);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
      for (let i = 0; i < attribs; i++) {
        gl.enableVertexAttribArray(i + 1);
        gl.vertexAttribPointer(i + 1, 4, gl.FLOAT, false, attribs * 16, i * 16);
        gl.vertexAttribDivisor(i + 1, 1);
      }
      gl.bindVertexArray(null);
      return v;
    };
    this.imageVao = vao(IMAGE_FLOATS / 4);
    this.rectVao = vao(RECT_FLOATS / 4);
    this.fullVao = vao(0);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  }

  // Uploads an image or tile map again on its next draw (after it changed).
  refresh(item: Image2d | IndexedImage | TileMap): void {
    if (item instanceof Image2d || item instanceof IndexedImage) {
      const t = this.textures.get(item);
      if (t) this.gl.deleteTexture(t);
      this.textures.delete(item);
    } else {
      const t = this.maps.get(item);
      if (t) this.gl.deleteTexture(t);
      this.maps.delete(item);
    }
  }

  // Draws the Stage's current frame (this closes the frame, like render()) and shows it on
  // the canvas, scaled to the canvas's size.
  draw(stage: Stage): void {
    const f = stage.frame();
    const gl = this.gl;
    const t = this.renderTarget(f.width, f.height);
    if (f.software) {
      // Drawn by the software renderer; shown (and the palette rule applied) like any frame.
      const bytes = stage.render(),
        row = f.width * 4,
        flipped = new Uint8Array(bytes.length);
      for (let y = 0; y < f.height; y++)
        flipped.set(bytes.subarray((f.height - 1 - y) * row, (f.height - y) * row), y * row);
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        0,
        0,
        f.width,
        f.height,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        flipped,
      );
      this.last = { w: f.width, h: f.height, palette: null };
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      this.show(null);
      return;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
    gl.viewport(0, 0, f.width, f.height);
    gl.disable(gl.SCISSOR_TEST);
    const bg = f.background;
    gl.clearColor((bg & 255) / 255, ((bg >>> 8) & 255) / 255, ((bg >>> 16) & 255) / 255, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.enable(gl.SCISSOR_TEST);
    const fresh = new Set<Image2d | IndexedImage>();
    this.palettesUsed.clear();
    for (const op of planFrame(f)) {
      // Pictures from stage.output() change every frame: upload each once per frame.
      if (op.op === 'images' && op.live && !fresh.has(op.image)) {
        fresh.add(op.image);
        this.refresh(op.image);
      }
      this.run(op, f.width, f.height);
    }
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    for (const tex of this.frameTextures) gl.deleteTexture(tex);
    this.frameTextures = [];
    for (const [colors, tex] of this.palettes)
      if (!this.palettesUsed.has(colors)) {
        gl.deleteTexture(tex);
        this.palettes.delete(colors);
      }
    this.last = { w: f.width, h: f.height, palette: f.palette };
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    this.show(f.palette);
  }

  // The last drawn picture as RGBA bytes, top row first, at the Stage's size (palette
  // applied): for comparing with the software renderer.
  readPixels(): Uint8Array {
    const gl = this.gl,
      last = this.last;
    if (!last) throw new Error('StageGl.readPixels: nothing drawn yet');
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, last.w, last.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, last.w, last.h);
    this.show(last.palette);
    const raw = new Uint8Array(last.w * last.h * 4);
    gl.readPixels(0, 0, last.w, last.h, gl.RGBA, gl.UNSIGNED_BYTE, raw);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    gl.deleteTexture(tex);
    // GL rows run bottom to top.
    const out = new Uint8Array(raw.length),
      row = last.w * 4;
    for (let y = 0; y < last.h; y++)
      out.set(raw.subarray((last.h - 1 - y) * row, (last.h - y) * row), y * row);
    return out;
  }

  private show(palette: readonly number[] | 'bgr555' | null): void {
    const gl = this.gl,
      p = this.present;
    gl.useProgram(p.program);
    gl.bindVertexArray(this.fullVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.target!.tex);
    gl.uniform1i(uniform(gl, p, 'pic'), 0);
    let mode = 0;
    if (palette === 'bgr555') mode = 2;
    else if (palette) {
      mode = 1;
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.paletteTexture(palette));
      gl.uniform1i(uniform(gl, p, 'pal'), 1);
      gl.uniform1i(uniform(gl, p, 'count'), palette.length);
    }
    gl.uniform1i(uniform(gl, p, 'mode'), mode);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private run(op: GlOp, W: number, H: number): void {
    const gl = this.gl;
    const scissor = (c: Clip) => gl.scissor(c.x0, H - c.y1, c.x1 - c.x0, c.y1 - c.y0);
    if (op.op === 'tilemap') {
      const c = op.command,
        ts = c.tileset,
        p = c.colors ? this.tilemapIndexed : this.tilemap;
      scissor(c.clip);
      gl.useProgram(p.program);
      gl.bindVertexArray(this.fullVao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.mapTexture(c.map));
      gl.uniform1i(uniform(gl, p, 'map'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.imageTexture(ts.image));
      gl.uniform1i(uniform(gl, p, 'tiles'), 1);
      gl.uniform2i(uniform(gl, p, 'scroll'), c.scrollX, c.scrollY);
      gl.uniform2i(uniform(gl, p, 'mapSize'), c.map.width, c.map.height);
      gl.uniform1i(uniform(gl, p, 'size'), ts.size);
      gl.uniform1i(uniform(gl, p, 'columns'), ts.columns);
      gl.uniform1i(uniform(gl, p, 'count'), ts.count);
      gl.uniform2i(uniform(gl, p, 'wrap'), c.wrapX ? 1 : 0, c.wrapY ? 1 : 0);
      gl.uniform1f(uniform(gl, p, 'screenH'), H);
      gl.uniform1i(uniform(gl, p, 'cells'), c.cells);
      if (c.lineX || c.lineY) {
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, this.linesTexture(c.lineX, c.lineY, H));
      }
      // Every sampler on its own unit, used or not: samplers of different kinds may not
      // share one.
      gl.uniform1i(uniform(gl, p, 'lines'), 3);
      gl.uniform1i(uniform(gl, p, 'rows'), 4);
      gl.uniform1i(uniform(gl, p, 'pal'), 2);
      gl.uniform1i(uniform(gl, p, 'useLines'), c.lineX || c.lineY ? 1 : 0);
      gl.uniform1f(uniform(gl, p, 'screenW'), W);
      const m = c.affine;
      gl.uniform1i(uniform(gl, p, 'affine'), m ? 1 : 0);
      if (m) {
        gl.uniform4i(uniform(gl, p, 'mat'), m.a, m.b, m.c, m.d);
        gl.uniform2i(uniform(gl, p, 'center'), m.cx, m.cy);
        gl.uniform2i(uniform(gl, p, 'aflip'), m.flipX ? 1 : 0, m.flipY ? 1 : 0);
        gl.uniform1i(uniform(gl, p, 'flipH'), m.flipHeight);
        gl.uniform1i(uniform(gl, p, 'outside'), m.outside);
        if (c.affineRows) {
          gl.activeTexture(gl.TEXTURE4);
          gl.bindTexture(
            gl.TEXTURE_2D,
            this.frameTexture(gl.RGBA32I, gl.RGBA_INTEGER, gl.INT, 1, H, c.affineRows),
          );
        }
        gl.uniform1i(uniform(gl, p, 'useRows'), c.affineRows ? 1 : 0);
      }
      if (c.colors) {
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, this.colorsTexture(c.colors));
        gl.uniform1i(uniform(gl, p, 'offset'), c.offset);
        gl.uniform1i(uniform(gl, p, 'psize'), c.paletteSize);
        gl.uniform1i(uniform(gl, p, 'pcount'), c.paletteCount);
        gl.uniform1i(uniform(gl, p, 'limit'), c.limit);
        gl.uniform1i(uniform(gl, p, 'tz'), (ts.image as IndexedImage).transparentZero ? 1 : 0);
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      return;
    }
    const p = op.op === 'images' ? (op.palette ? this.indexed : this.image) : this.rect;
    scissor(op.clip);
    gl.useProgram(p.program);
    gl.bindVertexArray(op.op === 'images' ? this.imageVao : this.rectVao);
    gl.uniform2f(uniform(gl, p, 'screen'), W, H);
    if (op.op === 'images') {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.imageTexture(op.image));
      gl.uniform1i(uniform(gl, p, 'img'), 0);
      gl.uniform2f(uniform(gl, p, 'texSize'), op.image.width, op.image.height);
      if (op.palette) {
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.colorsTexture(op.palette.colors));
        gl.uniform1i(uniform(gl, p, 'pal'), 1);
        gl.uniform1i(uniform(gl, p, 'limit'), op.palette.limit);
        gl.uniform1i(uniform(gl, p, 'tz'), (op.image as IndexedImage).transparentZero ? 1 : 0);
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.instances);
    gl.bufferData(gl.ARRAY_BUFFER, op.data, gl.STREAM_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, op.count);
  }

  private texture(): WebGLTexture {
    const gl = this.gl,
      tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  private imageTexture(img: Image2d | IndexedImage): WebGLTexture {
    let tex = this.textures.get(img);
    if (tex) return tex;
    const gl = this.gl;
    tex = this.texture();
    if (img instanceof IndexedImage) {
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R8UI,
        img.width,
        img.height,
        0,
        gl.RED_INTEGER,
        gl.UNSIGNED_BYTE,
        img.indices,
      );
      this.textures.set(img, tex);
      return tex;
    }
    const bytes = new Uint8Array(img.pixels.buffer, img.pixels.byteOffset, img.pixels.length * 4);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      img.width,
      img.height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      bytes,
    );
    this.textures.set(img, tex);
    return tex;
  }

  private mapTexture(map: TileMap): WebGLTexture {
    let tex = this.maps.get(map);
    if (tex) return tex;
    const gl = this.gl;
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    if (map.width > max || map.height > max)
      throw new RangeError(
        `StageGl: a ${map.width}x${map.height} map is larger than this GPU's ${max} texture limit`,
      );
    tex = this.texture();
    const cells = new Uint32Array(map.tiles.length);
    for (let i = 0; i < cells.length; i++) cells[i] = map.tiles[i]! | (map.attrs[i]! << 16);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.R32UI,
      map.width,
      map.height,
      0,
      gl.RED_INTEGER,
      gl.UNSIGNED_INT,
      cells,
    );
    this.maps.set(map, tex);
    return tex;
  }

  // A texture for this frame only, freed after it.
  private frameTexture(
    internal: number,
    format: number,
    type: number,
    w: number,
    h: number,
    data: ArrayBufferView,
  ): WebGLTexture {
    const tex = this.texture();
    this.gl.texImage2D(this.gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
    this.frameTextures.push(tex);
    return tex;
  }

  // Per-row scroll (x, y) as a 1 x height texture, made for each tilemap that has it.
  private linesTexture(x: Int32Array | null, y: Int32Array | null, h: number): WebGLTexture {
    const gl = this.gl;
    const data = new Int32Array(h * 2);
    for (let i = 0; i < h; i++) {
      data[i * 2] = x ? x[i]! : 0;
      data[i * 2 + 1] = y ? y[i]! : 0;
    }
    return this.frameTexture(gl.RG32I, gl.RG_INTEGER, gl.INT, 1, h, data);
  }

  // An indexed draw's palette colours (256) as a row of texels.
  private colorsTexture(colors: Uint32Array): WebGLTexture {
    this.palettesUsed.add(colors);
    let tex = this.palettes.get(colors);
    if (tex) return tex;
    const gl = this.gl;
    tex = this.texture();
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      256,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array(colors.buffer, colors.byteOffset, 1024),
    );
    this.palettes.set(colors, tex);
    return tex;
  }

  // The palette rule's colours as a row of texels.
  private paletteTexture(colors: readonly number[]): WebGLTexture {
    if (this.palette?.key === colors) return this.palette.tex;
    const gl = this.gl;
    if (this.palette) gl.deleteTexture(this.palette.tex);
    const max = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    if (colors.length > max)
      throw new RangeError(
        `StageGl: a ${colors.length}-colour palette is more than this GPU's ${max}`,
      );
    const tex = this.texture();
    const row = new Uint32Array(colors.map((c) => (c | 0xff000000) >>> 0));
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      colors.length,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array(row.buffer),
    );
    this.palette = { key: colors, tex };
    return tex;
  }

  private renderTarget(w: number, h: number) {
    const gl = this.gl;
    if (this.target && this.target.w === w && this.target.h === h) return this.target;
    if (this.target) {
      gl.deleteFramebuffer(this.target.fb);
      gl.deleteTexture(this.target.tex);
    }
    const tex = this.texture();
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    this.target = { fb, tex, w, h };
    return this.target;
  }
}

export { StageGl };
