// @ts-check
// Shows a console's finished picture with WebGL2: the drawing stays in software, and only
// the upload and the color conversion move to the GPU. Two kinds of picture:
// - 'bgr555': a Uint16Array of 15-bit colors (poly's Framebuffer15, or the SNES renderer's
//   `colors`), uploaded as it is. The shader spreads each channel over 8 bits with integer
//   operations, so the result is the software conversion's, bit for bit;
// - 'rgba': bytes that are converted already (what NES and SNES render() gives).
// The canvas has the picture's size, one GPU pixel per picture pixel; CSS scales it.

/** @typedef {{ kind: 'bgr555', width: number, height: number, pixels: Uint16Array } | { kind: 'rgba', width: number, height: number, pixels: Uint8ClampedArray }} Picture */

// One triangle that covers the canvas.
const VERTEX = `#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}`;

const HEAD = `#version 300 es
precision highp float;
precision highp int;
uniform int height;
out vec4 color;
ivec2 at() { return ivec2(int(gl_FragCoord.x), height - 1 - int(gl_FragCoord.y)); }
`;

const FRAGMENTS = {
  bgr555: `${HEAD}
uniform highp usampler2D picture;
void main() {
  uint c = texelFetch(picture, at(), 0).r;
  uvec3 v = uvec3(c, c >> 5, c >> 10) & 31u;
  color = vec4(vec3((v << 3) | (v >> 2)) / 255.0, 1.0);
}`,
  rgba: `${HEAD}
uniform highp sampler2D picture;
void main() { color = texelFetch(picture, at(), 0); }`,
};

function compile(
  /** @type {WebGL2RenderingContext} */ gl,
  /** @type {number} */ type,
  /** @type {string} */ source,
) {
  const shader = /** @type {WebGLShader} */ (gl.createShader(type));
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost())
    throw new Error(`shader: ${gl.getShaderInfoLog(shader)}`);
  return shader;
}

class GpuPicture {
  /** @type {{ kind: Picture['kind'], width: number, height: number } | null} */
  ready = null;
  /** @type {WebGLTexture | null} */
  texture = null;
  /** @type {WebGLProgram | null} */
  program = null;

  // Null without WebGL2: keep ConsoleCanvas then. A canvas that has a 2D context cannot
  // get a WebGL one, so decide before making either.
  static create(/** @type {HTMLCanvasElement} */ canvas) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
    return gl && new GpuPicture(canvas, gl);
  }

  constructor(/** @type {HTMLCanvasElement} */ canvas, /** @type {WebGL2RenderingContext} */ gl) {
    this.canvas = canvas;
    this.gl = gl;
    // After a lost context everything is made again by the next draw.
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.ready = this.texture = this.program = null;
    });
  }

  // Program and texture for a kind and size of picture; kept until either changes.
  prepare(/** @type {Picture} */ p) {
    const { gl, canvas } = this;
    gl.deleteProgram(this.program);
    gl.deleteTexture(this.texture);
    canvas.width = p.width;
    canvas.height = p.height;
    gl.viewport(0, 0, p.width, p.height);
    const program = (this.program = /** @type {WebGLProgram} */ (gl.createProgram()));
    const shaders = [
      compile(gl, gl.VERTEX_SHADER, VERTEX),
      compile(gl, gl.FRAGMENT_SHADER, FRAGMENTS[p.kind]),
    ];
    for (const s of shaders) gl.attachShader(program, s);
    gl.linkProgram(program);
    for (const s of shaders) gl.deleteShader(s);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(`program: ${gl.getProgramInfoLog(program)}`);
    gl.useProgram(program);
    gl.uniform1i(gl.getUniformLocation(program, 'height'), p.height);
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    const format = p.kind === 'rgba' ? gl.RGBA8 : gl.R16UI;
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, p.width, p.height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, p.kind === 'rgba' ? 4 : 2);
    this.ready = { kind: p.kind, width: p.width, height: p.height };
  }

  draw(/** @type {Picture} */ p) {
    const { gl, ready: r } = this,
      { kind, width, height, pixels } = p;
    if (gl.isContextLost()) return;
    if (r?.kind !== kind || r.width !== width || r.height !== height) this.prepare(p);
    const [format, type] =
      kind === 'rgba' ? [gl.RGBA, gl.UNSIGNED_BYTE] : [gl.RED_INTEGER, gl.UNSIGNED_SHORT];
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, format, type, pixels);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // The canvas's pixels as RGBA, top row first, right after a draw: for checks only, as
  // reading back waits for the GPU.
  read() {
    const { gl, canvas } = this,
      row = canvas.width * 4,
      up = new Uint8Array(row * canvas.height),
      out = new Uint8ClampedArray(up.length);
    gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, up);
    for (let y = 0; y < canvas.height; y++)
      out.set(up.subarray(y * row, (y + 1) * row), (canvas.height - 1 - y) * row);
    return out;
  }
}

export { GpuPicture };
