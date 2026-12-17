import { Camera } from '@rosie-engine/poly';
import { RotationView } from './PlaneRotation.js';
type FloorOptions = {
    unit?: number;
};
declare function floorPlane(camera: Camera, width: number, height: number, o?: FloorOptions): RotationView;
export { floorPlane, FloorOptions };
