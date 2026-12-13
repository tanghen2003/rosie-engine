// The root of what is drawn, and the camera that looks at it, shaped like three.js's Scene
// and PerspectiveCamera but in integers.
// - Scene: a background color (BGR555, or null to keep the picture), ambient light, one
//   directional light and depth fog. Light colors use 128 per channel as full light;
//   up to 255 is brighter than the material's own color.
// - Camera: a position and a target; lookAt and orbit set them. `focal` is the projection
//   distance in pixels (the picture is width / focal of the depth across), `near` the
//   closest depth drawn (nearer faces are dropped whole: there is no clipping).
import { fixedSin, fixedCos } from '@rosie-engine/core';
import { Color, Object3D, Vector3 } from './Object3D.js';

type DirectionalLight = {
  direction: readonly number[]; // toward the light, any length; [0, -1, 0] is overhead
  color: Color;
};
// Faces at depth `near` or closer keep their color; at `far` or beyond they take `color`
// (textured faces darken toward black instead, as a texture can only be scaled).
type Fog = { near: number; far: number; color: Color };

class Scene extends Object3D {
  background: number | null = 0;
  ambient: Color = [128, 128, 128];
  light: DirectionalLight | null = null;
  fog: Fog | null = null;
}

type CameraOptions = { focal?: number; near?: number };

class Camera {
  readonly position = new Vector3(0, -400, -400);
  readonly target = new Vector3();
  readonly focal: number;
  readonly near: number;

  constructor(o: CameraOptions = {}) {
    this.focal = o.focal ?? 256;
    this.near = o.near ?? 32;
    if (!Number.isInteger(this.focal) || this.focal < 1)
      throw new RangeError(`focal ${this.focal}`);
    if (!Number.isInteger(this.near) || this.near < 1) throw new RangeError(`near ${this.near}`);
  }

  lookAt(x: number, y: number, z: number): this {
    this.target.set(x, y, z);
    return this;
  }

  // Looks at (x, y, z) from `distance` away, `pitch` down from level and turned `yaw` from
  // looking north (angles in ANGLE_UNITS; a quarter turn of yaw looks east).
  orbit(x: number, y: number, z: number, distance: number, pitch: number, yaw = 0): this {
    const cp = fixedCos(pitch) >> 4,
      sp = fixedSin(pitch) >> 4,
      sy = fixedSin(yaw) >> 4,
      cy = fixedCos(yaw) >> 4;
    this.target.set(x, y, z);
    this.position.set(
      x - ((((cp * sy) >> 12) * distance) >> 12),
      y - ((sp * distance) >> 12),
      z - ((((cp * cy) >> 12) * distance) >> 12),
    );
    return this;
  }
}

export { Scene, Camera, CameraOptions, DirectionalLight, Fog };
