// @ts-check
// The camera and the drawing list for one frame. World units: x east, y down (the floor is
// y = 0, things above it are negative), z north. The camera looks down at a fixed pitch
// from the south and only moves sideways, so the picture never rotates.
//
// Faces go in as quads with an outward normal. A face is skipped when it points away from
// the camera or a corner is behind the near plane; the rest become two triangles, either
// drawn at once in order (the floor) or sorted by the ordering table (everything standing).
import { rotation } from '../render3d/gte.mjs';
import { OrderingTable } from '../render3d/ordering.mjs';
import { SUB } from '../content/tuning.mjs';

const W = 320,
  H = 240;
const FOCAL = 256; // projection distance: the picture is 320 / 256 of the depth across
const DIST = 500; // camera to target
const PITCH = 660; // down from level, ANGLE_UNITS (about 58 degrees)
const NEAR = 32;
const R = rotation(PITCH, 0, 0);

/** @typedef {import('../render3d/raster.mjs').Vertex} Vertex */
/** @typedef {import('../render3d/raster.mjs').Texture} Texture */
/** @typedef {[mode: 'flat' | 'gouraud' | 'texture' | 'texture-shaded' | 'blend' | 'add', a: Vertex, b: Vertex, c: Vertex, tex: Texture | undefined]} Prim */

class View {
  constructor() {
    /** @type {OrderingTable<Prim>} */
    this.ot = new OrderingTable(512, 2);
    /** @type {Prim[]} the floor, drawn first and in order */
    this.floor = [];
    this.t = [0, 0, 0];
    this.eye = [0, 0, 0];
  }

  // Starts a frame looking at (x, y) in simulation sub-units (y is the map's row axis).
  /** @param {number} camX @param {number} camY */
  begin(camX, camY) {
    const tx = Math.trunc(camX / SUB),
      tz = -Math.trunc(camY / SUB);
    this.t[0] = -((R[0] * tx + R[2] * tz) >> 12);
    this.t[1] = -((R[3] * tx + R[5] * tz) >> 12);
    this.t[2] = -((R[6] * tx + R[8] * tz) >> 12) + DIST;
    // The eye in world space: target minus DIST along the viewing direction (R's last row).
    this.eye[0] = tx;
    this.eye[1] = -((DIST * R[7]) >> 12);
    this.eye[2] = tz - ((DIST * R[8]) >> 12);
    this.ot.clear();
    this.floor.length = 0;
  }

  // Projects a world point; z < 0 means behind the near plane.
  /** @param {number} x @param {number} y @param {number} z @returns {Vertex & { z: number }} */
  project(x, y, z) {
    const vx = ((R[0] * x + R[1] * y + R[2] * z) >> 12) + this.t[0];
    const vy = ((R[3] * x + R[4] * y + R[5] * z) >> 12) + this.t[1];
    const vz = ((R[6] * x + R[7] * y + R[8] * z) >> 12) + this.t[2];
    if (vz < NEAR) return { x: 0, y: 0, z: -1, r: 0, g: 0, b: 0, u: 0, v: 0 };
    // Integer screen coordinates: this rounding is the 32-bit era's vertex wobble.
    return {
      x: (W >> 1) + Math.trunc((vx * FOCAL) / vz),
      y: (H >> 1) + Math.trunc((vy * FOCAL) / vz),
      z: vz,
      r: 0,
      g: 0,
      b: 0,
      u: 0,
      v: 0,
    };
  }

  // Whether a face with outward normal n through point p faces the eye.
  /** @param {number[]} n @param {number[]} p */
  facing(n, p) {
    return (
      n[0] * (this.eye[0] - p[0]) + n[1] * (this.eye[1] - p[1]) + n[2] * (this.eye[2] - p[2]) > 0
    );
  }

  /**
   * Adds a quad (corners in order around it). colors: one [r, g, b] for all corners or four;
   * uv: [u0, v0, ... u3, v3]. Returns false when skipped.
   * @param {number[][]} pts @param {number[]} n @param {Prim[0]} mode
   * @param {number[][]} colors @param {number[] | null} uv @param {Texture | undefined} tex
   * @param {boolean} [floor] draw in order with the floor instead of sorting
   */
  quad(pts, n, mode, colors, uv, tex, floor = false) {
    if (!this.facing(n, pts[0])) return false;
    const v = pts.map((p) => this.project(p[0], p[1], p[2]));
    if (v.some((q) => q.z < 0)) return false;
    if (v.every((q) => q.x < 0) || v.every((q) => q.x >= W)) return false;
    if (v.every((q) => q.y < 0) || v.every((q) => q.y >= H)) return false;
    v.forEach((q, i) => {
      const c = colors[colors.length === 1 ? 0 : i];
      q.r = c[0];
      q.g = c[1];
      q.b = c[2];
      if (uv) {
        q.u = uv[i * 2];
        q.v = uv[i * 2 + 1];
      }
    });
    /** @type {Prim} */
    const t1 = [mode, v[0], v[1], v[2], tex],
      t2 = /** @type {Prim} */ ([mode, v[0], v[2], v[3], tex]);
    if (floor) this.floor.push(t1, t2);
    else {
      const z = (v[0].z + v[1].z + v[2].z + v[3].z) >> 2;
      this.ot.add(z, t1);
      this.ot.add(z, t2);
    }
    return true;
  }

  // Adds a flat-colored triangle lying on the floor, drawn with the floor (after what is
  // already there): sight cones, light spots.
  /** @param {number[][]} pts @param {Prim[0]} mode @param {number[]} color */
  floorTri(pts, mode, color) {
    const v = pts.map((p) => this.project(p[0], p[1], p[2]));
    if (v.some((q) => q.z < 0)) return;
    if (v.every((q) => q.x < 0) || v.every((q) => q.x >= W)) return;
    if (v.every((q) => q.y < 0) || v.every((q) => q.y >= H)) return;
    [v[0].r, v[0].g, v[0].b] = color;
    this.floor.push([mode, v[0], v[1], v[2], undefined]);
  }
}

export { View, W, H };
