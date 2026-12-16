type CameraShake = {
    power: number;
    frames: number;
    left: number;
};
declare function cameraShake(): CameraShake;
declare function startShake(s: CameraShake, power: number, frames: number): void;
declare function stepShake(s: CameraShake): void;
declare function shakeOffset(s: Readonly<CameraShake>): {
    x: number;
    y: number;
};
export { CameraShake, cameraShake, startShake, stepShake, shakeOffset };
