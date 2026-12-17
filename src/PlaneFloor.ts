// The ground of a 3D scene as a rotation plane: one command for the whole floor where quads
// would need hundreds. Its map lies on y = 0 under the camera that draws the scene, so what
// stands on the ground stands on the map.
import { Camera, cameraMatrix } from '@rosie-engine/poly';
import { PLANE_ONE, RotationView } from './PlaneRotation.js';

type FloorOptions = {
  // World units for one pixel of the map (default 1).
  unit?: number;
};

const SCALE_MAX = 128 * 65536;

// The view of the floor for unit.setRotation, on a picture of width x height. The map's
// pixel (x, y) is the world's (x, 0, -y) times `unit`: its top is north, as planeGeometry
// lays a texture. Rows at or above the horizon, or so far that the plane cannot hold them,
// are empty. A camera at or below the ground sees no floor.
function floorPlane(
  camera: Camera,
  width: number,
  height: number,
  o: FloorOptions = {},
): RotationView {
  const unit = o.unit ?? 1;
  if (!Number.isInteger(unit) || unit < 1) throw new RangeError(`floor unit ${unit}`);
  const m = cameraMatrix(camera),
    { x, y, z } = camera.position;
  // A pixel of row v points (across, v - middle, focal) from the eye. The matrix turns that
  // to the world, and the row's scale stretches it until it has fallen to the ground.
  const middle = height >> 1;
  const lineScale = Array.from({ length: height }, (_, v) => {
    const fall = m[4]! * (v - middle) + m[7]! * camera.focal;
    const scale = fall > 0 ? Math.trunc((-y * 4096 * 65536) / (fall * unit)) : 0;
    return scale > 0 && scale <= SCALE_MAX ? scale : null;
  });
  const small = (v: number) => v >> 2; // 4.12 to the plane's 1024
  return {
    matrix: [small(m[0]!), small(m[3]!), small(m[6]!), small(-m[2]!), small(-m[5]!), small(-m[8]!)],
    start: [-(width >> 1) * PLANE_ONE, -middle * PLANE_ONE, camera.focal * PLANE_ONE],
    lineStep: [0, PLANE_ONE],
    dotStep: [PLANE_ONE, 0],
    view: [0, 0, 0],
    center: [0, 0, 0],
    move: [Math.trunc((x * PLANE_ONE) / unit), Math.trunc((-z * PLANE_ONE) / unit)],
    lineScale,
  };
}

export { floorPlane, FloorOptions };
