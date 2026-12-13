// The root of what is drawn, and the camera that looks at it, shaped like three.js's Scene
// and PerspectiveCamera but in integers.
// - Scene: a background color (BGR555, or null to keep the picture), ambient light, up to
//   three directional lights and depth fog. Light colors use 128 per channel as full light;
//   up to 255 is brighter than the material's own color.
// - Camera: a position and a target; lookAt and orbit set them. `focal` is the projection
//   distance in pixels (the picture is width / focal of the depth across), `near` the
//   closest depth drawn (what happens to nearer faces is the renderer's `near` option).
//   Both may change between renders (a zoom, a scope); the renderer checks them.
import { fixedSin, fixedCos } from '@rosie-engine/core';
import { Color, Object3D, Vector3 } from './Object3D.js';

type DirectionalLight = {
  direction: readonly number[]; // toward the light, any length; [0, -1, 0] is overhead
  color: Color;
};
// Faces at depth `near` or closer keep their color; at `far` or beyond they take `color`
// Textured faces darken toward black instead (mode 'darken', the default: a texture can
// only be scaled), unless mode is 'mix', which adds the fog color after texturing as well
// (an extension: the consoles of the era could not do this in one pass).
type Fog = { near: number; far: number; color: Color; mode?: 'darken' | 'mix' };

// The most directional lights a scene may have (the size of the era's light matrix).
const MAX_LIGHTS = 3;

class Scene extends Object3D {
  background: number | null = 0;
  ambient: Color = [128, 128, 128];
  lights: DirectionalLight[] = [];
  fog: Fog | null = null;
}

type CameraOptions = { focal?: number; near?: number };

class Camera {
  readonly position = new Vector3(0, -400, -400);
  readonly target = new Vector3();
  focal: number;
  near: number;

  constructor(o: CameraOptions = {}) {
    this.focal = o.focal ?? 256;
    this.near = o.near ?? 32;
    checkCamera(this);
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

// Throws unless focal and near are whole numbers of at least 1.
function checkCamera(c: Camera): void {
  if (!Number.isInteger(c.focal) || c.focal < 1) throw new RangeError(`focal ${c.focal}`);
  if (!Number.isInteger(c.near) || c.near < 1) throw new RangeError(`near ${c.near}`);
}

export { MAX_LIGHTS, Scene, Camera, checkCamera, CameraOptions, DirectionalLight, Fog };
