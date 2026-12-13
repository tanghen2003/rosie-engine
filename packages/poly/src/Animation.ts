// Keyframe animation for scene graphs: a clip is a set of tracks, each moving one property
// of one named object (rotation.x, position.y, scale.z, ...) through integer keyframes.
// Values between keys are interpolated in integers, so a pose depends only on the clip and
// the frame number. Keep the frame in the game state and apply the clip in the presenter:
// replays then pose every figure the same way. apply remembers which object each track
// moves under a root, and looks again only when it is missing, renamed or moved away.
import { Object3D } from './Object3D.js';

type TrackPath = `${'position' | 'rotation' | 'scale'}.${'x' | 'y' | 'z'}`;
// One property of the object named `target`: [frame, value] keys in frame order.
type Track = { target: string; path: TrackPath; keys: readonly (readonly [number, number])[] };
type ClipOptions = { loop?: boolean };

const PATH = /^(position|rotation|scale)\.(x|y|z)$/;

class AnimationClip {
  // The frame of the last key: a looping clip starts again after it.
  readonly length: number;
  readonly loop: boolean;
  // Per root: the object each track moves (null until one has its name).
  private readonly found = new WeakMap<Object3D, (Object3D | null)[]>();

  constructor(
    readonly name: string,
    readonly tracks: readonly Track[],
    o: ClipOptions = {},
  ) {
    this.loop = o.loop ?? true;
    for (const t of tracks) {
      if (!PATH.test(t.path)) throw new RangeError(`clip ${name}: no property ${t.path}`);
      if (t.keys.length === 0) throw new RangeError(`clip ${name}: track ${t.path} has no keys`);
      t.keys.forEach(([f, v], i) => {
        if (!Number.isInteger(f) || !Number.isInteger(v) || (i > 0 && f <= t.keys[i - 1]![0]))
          throw new RangeError(`clip ${name}: key ${i} of ${t.target} ${t.path}`);
      });
    }
    this.length = Math.max(0, ...tracks.map((t) => t.keys[t.keys.length - 1]![0]));
  }

  // The value of a track at a frame (looped or held at the ends).
  valueAt(track: Track, frame: number): number {
    const f =
      this.loop && this.length > 0 ? ((frame % this.length) + this.length) % this.length : frame;
    const k = track.keys;
    if (f <= k[0]![0]) return k[0]![1];
    for (let i = 1; i < k.length; i++) {
      const [f1, v1] = k[i]!;
      if (f < f1) {
        const [f0, v0] = k[i - 1]!;
        return v0 + Math.trunc(((v1 - v0) * (f - f0)) / (f1 - f0));
      }
    }
    return k[k.length - 1]![1];
  }

  // Poses the objects under root for a frame. Tracks whose object is missing are skipped.
  apply(root: Object3D, frame: number): void {
    let found = this.found.get(root);
    if (!found) this.found.set(root, (found = []));
    for (const [i, t] of this.tracks.entries()) {
      let o = found[i];
      if (!o || o.name !== t.target || !under(o, root))
        o = found[i] = root.getObjectByName(t.target);
      if (!o) continue;
      const [prop, axis] = t.path.split('.') as [
        'position' | 'rotation' | 'scale',
        'x' | 'y' | 'z',
      ];
      o[prop][axis] = this.valueAt(t, frame);
    }
  }
}

// Whether o is root or below it.
function under(o: Object3D, root: Object3D): boolean {
  for (let n: Object3D | null = o; n; n = n.parent) if (n === root) return true;
  return false;
}

export { AnimationClip, Track, TrackPath, ClipOptions };
