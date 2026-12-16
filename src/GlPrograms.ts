// StageGl's shaders, and what every StageGl on one WebGL context shares: the compiled
// programs, and the care for a lost context.
//
// A browser may take a context away (a GPU reset, a sleeping phone, too many contexts).
// Everything made on it is gone then, and it comes back, empty, only if the page asks for it
// in the lost event. `contextOf` does that: `generation` counts the losses, so a StageGl
// can tell that its objects are from before one, and `redraw` runs when the context is back.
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
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS) && !gl.isContextLost())
      throw new Error(`StageGl shader: ${gl.getShaderInfoLog(sh) ?? 'does not compile'}`);
    gl.attachShader(program, sh);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost())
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
// What the StageGls on one WebGL context share.
type GlContext = {
  generation: number;
  programs: Programs | null;
  // Shows the last picture again: set by the StageGl that drew it.
  redraw: (() => void) | null;
};
const contexts = new WeakMap<GL, GlContext>();
function contextOf(gl: GL): GlContext {
  let c = contexts.get(gl);
  if (c) return c;
  const made: GlContext = (c = { generation: 0, programs: null, redraw: null });
  contexts.set(gl, made);
  gl.canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault(); // without this the browser never restores it
    made.generation++;
    made.programs = null;
  });
  gl.canvas.addEventListener('webglcontextrestored', () => made.redraw?.());
  return c;
}

function programsOf(gl: GL): Programs {
  return (contextOf(gl).programs ??= {
    image: compile(gl, IMAGE_VS, IMAGE_FS),
    rect: compile(gl, RECT_VS, RECT_FS),
    tilemap: compile(gl, FULL_VS, tilemapFs(false)),
    indexed: compile(gl, IMAGE_VS, INDEXED_FS),
    tilemapIndexed: compile(gl, FULL_VS, tilemapFs(true)),
    present: compile(gl, FULL_VS, PRESENT_FS),
  });
}

function uniform(gl: GL, p: Program, name: string): WebGLUniformLocation | null {
  if (!p.uniforms.has(name)) p.uniforms.set(name, gl.getUniformLocation(p.program, name));
  return p.uniforms.get(name)!;
}

export { GL, Program, Programs, GlContext, contextOf, programsOf, uniform };
