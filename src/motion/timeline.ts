import type { Pose } from '../avatar/restPose';
import type { FaceTag } from '../gloss/faceTags';
import type { FaceFrame, FPS } from './clip';

/** Which sign plays where. Frame indices, both inclusive. */
export interface Segment {
  gloss: string;
  start: number;
  end: number;
  reviewed: boolean;
}

/** What the avatar stage plays (PLAN.md, Motion timeline). */
export interface Timeline {
  fps: typeof FPS;
  frames: Pose[];
  clipFace: FaceFrame[];
  faceTags: { type: FaceTag; start: number; end: number }[];
  segments: Segment[];
}
