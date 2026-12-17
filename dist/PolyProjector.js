// The part of drawing a Scene that does not depend on how faces are drawn: PolyRenderer and
// other renderers extend it and say what to do with each face.
// - every corner is turned and moved in 4.12 integers and projected to whole pixels (the
//   vertex wobble of the era);
// - a face is dropped when it points away from the eye (unless double-sided), reaches in
//   front of the camera's `near` (unless the renderer keeps those) or is off the picture;
// - faces are lit from their normal or from corner normals, and fogged per corner by depth
//   (see PolyLighting).
// With divide 'table', corners project through the era's table divide (PolyDivide): a
// pixel off here and there, and very near points squashed toward the middle.
// Each render counts the faces it looked at, drew and left out, and why.
import { fixedAtan2, isqrt } from '@rosie-engine/core';
import { mul, rotation } from './PolyMath.js';
import { divideTable } from './PolyDivide.js';
import { Mesh } from './Object3D.js';
import { faceColors, sceneLights, turn } from './PolyLighting.js';
import { checkCamera } from './Scene.js';
// Turns the world to the camera's view. Its rows are the view's right, down and forward.
function cameraMatrix(camera) {
    const p = camera.position, t = camera.target;
    const dx = t.x - p.x, dy = t.y - p.y, dz = t.z - p.z;
    const yaw = fixedAtan2(dx, dz), pitch = fixedAtan2(dy, isqrt(dx * dx + dz * dz));
    return mul(rotation(pitch, 0, 0), rotation(0, -yaw, 0));
}
class PolyProjector {
    constructor() {
        this.divide = 'exact';
        // Counts for the last render, billboards included: faces looked at and drawn, and those
        // left out for facing away, reaching nearer than `near`, or lying off the picture.
        this.faces = 0;
        this.drawn = 0;
        this.backFaces = 0;
        this.nearFaces = 0;
        this.offPicture = 0;
        this.view = rotation(0, 0, 0);
        this.eye = [0, 0, 0];
        this.vp = { x: 0, y: 0, w: 320, h: 240 };
        this.focal = 256;
        this.near = 32;
    }
    // Whether faces with corners nearer than `near` come to drawFace rather than being dropped.
    get keepsNear() {
        return false;
    }
    // Whether a face has a texture: its light then scales the texture, and fog darkens it.
    isTextured({ mesh }) {
        return !!mesh.material.map;
    }
    checkDivide() {
        if (this.divide !== 'exact' && this.divide !== 'table')
            throw new RangeError(`divide ${String(this.divide)}`);
    }
    // Aims at the camera for a picture of width x height, or for a viewport (a render does
    // this itself).
    setCamera(camera, width, height, viewport) {
        const p = camera.position;
        this.view = cameraMatrix(camera);
        [this.eye[0], this.eye[1], this.eye[2]] = [p.x, p.y, p.z];
        this.vp = viewport ?? { x: 0, y: 0, w: width, h: height };
        checkCamera(camera);
        [this.focal, this.near] = [camera.focal, camera.near];
    }
    // A world point in view space: x right, y down, z away from the eye.
    toView(x, y, z) {
        const m = this.view, e = this.eye;
        const ex = x - e[0], ey = y - e[1], ez = z - e[2];
        return [
            (m[0] * ex + m[1] * ey + m[2] * ez) >> 12,
            (m[3] * ex + m[4] * ey + m[5] * ez) >> 12,
            (m[6] * ex + m[7] * ey + m[8] * ez) >> 12,
        ];
    }
    toScreen(vx, vy, vz) {
        const v = this.vp;
        if (this.divide === 'table') {
            const q = divideTable(this.focal, vz);
            return {
                x: v.x + (v.w >> 1) + Math.floor((vx * q) / 65536),
                y: v.y + (v.h >> 1) + Math.floor((vy * q) / 65536),
                z: vz,
            };
        }
        return {
            x: v.x + (v.w >> 1) + Math.trunc((vx * this.focal) / vz),
            y: v.y + (v.h >> 1) + Math.trunc((vy * this.focal) / vz),
            z: vz,
        };
    }
    // Where a world point lands on the picture of the last camera set; z < 0 when nearer than
    // `near`. For things drawn over the picture (bars over heads, labels).
    project(x, y, z) {
        const [vx = 0, vy = 0, vz = 0] = this.toView(x, y, z);
        return vz < this.near ? { x: 0, y: 0, z: -1 } : this.toScreen(vx, vy, vz);
    }
    // Goes through the scene, parents first, after setCamera. Counts start again from 0.
    projectScene(scene) {
        scene.updateWorld();
        this.faces = this.drawn = this.backFaces = this.nearFaces = this.offPicture = 0;
        const L = sceneLights(scene);
        const walk = (n) => {
            if (!n.visible)
                return;
            this.visit(n, scene, L);
            for (const c of n.children)
                walk(c);
        };
        walk(scene);
    }
    // Draws one object, without its children. A renderer adds the kinds it knows.
    visit(node, scene, L) {
        if (node instanceof Mesh)
            this.projectMesh(node, scene, L);
    }
    // Turns, culls, lights and hands over every face of one mesh.
    projectMesh(mesh, scene, L) {
        const m = mesh.matrixWorld, t = mesh.positionWorld, geo = mesh.geometry, mat = mesh.material;
        const world = geo.positions.map(([x = 0, y = 0, z = 0]) => [
            ((m[0] * x + m[1] * y + m[2] * z) >> 12) + t[0],
            ((m[3] * x + m[4] * y + m[5] * z) >> 12) + t[1],
            ((m[6] * x + m[7] * y + m[8] * z) >> 12) + t[2],
        ]);
        const view = world.map((w) => this.toView(w[0], w[1], w[2]));
        for (const [index, f] of geo.faces.entries()) {
            this.faces++;
            const wn = turn(m, f.normal);
            if (!mat.doubleSided && !mat.blending && !this.facesEye(wn, world[f.idx[0]])) {
                this.backFaces++;
                continue;
            }
            const vs = f.idx.map((i) => view[i]);
            const near = vs.some((v) => v[2] < this.near);
            if (near && !this.keepsNear) {
                this.nearFaces++;
                continue;
            }
            if (!near && !this.onPicture(vs.map((v) => this.toScreen(v[0], v[1], v[2])))) {
                this.offPicture++;
                continue;
            }
            const colors = faceColors(mat, geo, m, f, wn, vs.map((v) => v[2]), scene, L, this.isTextured({ mesh, index }));
            const corners = vs.map((v, k) => corner(v, colors[k], f.uv, k));
            if (this.drawFace({ mesh, index, corners, colors }))
                this.drawn++;
            else if (near)
                this.nearFaces++;
            else
                this.offPicture++;
        }
    }
    // Where a camera-facing rectangle lands, or null when it is not drawn; counts it.
    projectBillboard(b) {
        this.faces++;
        const t = b.positionWorld;
        const [vx = 0, vy = 0, vz = 0] = this.toView(t[0], t[1], t[2]);
        if (vz < this.near) {
            this.nearFaces++;
            return null;
        }
        const p = this.toScreen(vx, vy, vz), hw = Math.trunc((b.width * this.focal) / (2 * vz)), h = Math.trunc((b.height * this.focal) / vz);
        const x0 = p.x - hw, x1 = p.x + hw, y0 = b.anchor === 'bottom' ? p.y - h : p.y - (h >> 1), y1 = y0 + h;
        const ends = [
            { x: x0, y: y0, z: vz },
            { x: x1, y: y1, z: vz },
        ];
        if (hw <= 0 || h <= 0 || !this.onPicture(ends)) {
            this.offPicture++;
            return null;
        }
        this.drawn++;
        return { x0, y0, x1, y1, z: vz };
    }
    // Whether a face with world normal n through point p faces the eye.
    facesEye(n, p) {
        const e = this.eye;
        return n[0] * (e[0] - p[0]) + n[1] * (e[1] - p[1]) + n[2] * (e[2] - p[2]) > 0;
    }
    // Whether points can touch the viewport: not all of them past one of its sides.
    onPicture(v) {
        const { x, y, w, h } = this.vp;
        if (v.every((q) => q.x < x) || v.every((q) => q.x >= x + w))
            return false;
        return !(v.every((q) => q.y < y) || v.every((q) => q.y >= y + h));
    }
}
// A view-space corner with its color, fog color and texture coordinates (pair k of uv).
function corner(v, c, uv, k) {
    return {
        x: v[0],
        y: v[1],
        z: v[2],
        r: c.c[0],
        g: c.c[1],
        b: c.c[2],
        u: uv?.[k * 2] ?? 0,
        v: uv?.[k * 2 + 1] ?? 0,
        fr: c.fog?.[0] ?? 0,
        fg: c.fog?.[1] ?? 0,
        fb: c.fog?.[2] ?? 0,
    };
}
export { PolyProjector, cameraMatrix, corner, };
