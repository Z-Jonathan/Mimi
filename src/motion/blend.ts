import { samplePose } from '../avatar/motionPlayer';
import type { Pose } from '../avatar/restPose';

/** Frames to raise the hands from rest, and to lower them again. */
export const REST_BLEND_FRAMES = 12;

export const ease = (t: number): number => t * t * (3 - 2 * t);

/** Slerps every bone from `a` to `b`. Bones missing from a pose count as at rest. */
export const blendPoses = (a: Pose, b: Pose, t: number): Pose => samplePose({ fps: 1, frames: [a, b] }, t);

/** The `count` eased poses between `from` and `to`, not including either. Passes through `via` if given. */
export function posesBetween(from: Pose, to: Pose, count: number, via?: Pose): Pose[] {
  return Array.from({ length: count }, (_, i) => {
    const t = (i + 1) / (count + 1);
    if (!via) return blendPoses(from, to, ease(t));
    return t < 0.5 ? blendPoses(from, via, ease(t * 2)) : blendPoses(via, to, ease(t * 2 - 1));
  });
}
