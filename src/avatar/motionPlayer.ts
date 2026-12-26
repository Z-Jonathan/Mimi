import type { VRMHumanBoneName } from '@pixiv/three-vrm';
import { Quaternion } from 'three';
import { REST_POSE, type Pose, type Quat } from './restPose';

/** The part of a motion the player needs. Clips and motion timelines both fit. */
export interface Motion {
  fps: number;
  frames: readonly Pose[];
}

const IDENTITY: Quat = [0, 0, 0, 1];

const qa = new Quaternion();
const qb = new Quaternion();

/** Seconds from the first frame to the last. */
export function motionDuration(motion: Motion): number {
  return (motion.frames.length - 1) / motion.fps;
}

/**
 * The pose at `seconds`, slerped between the two nearest frames and clamped to
 * the motion's ends. A bone missing from a frame holds the rest pose there.
 */
export function samplePose(motion: Motion, seconds: number): Pose {
  const last = motion.frames.length - 1;
  const position = Math.min(Math.max(seconds * motion.fps, 0), last);
  const index = Math.floor(position);
  const a = motion.frames[index];
  const b = motion.frames[Math.min(index + 1, last)];
  if (!a || !b) throw new Error('cannot sample a motion with no frames');

  const pose: Pose = { ...REST_POSE };
  for (const bone of Object.keys({ ...a, ...b }) as VRMHumanBoneName[]) {
    const rest = REST_POSE[bone] ?? IDENTITY;
    qa.fromArray(a[bone] ?? rest);
    qb.fromArray(b[bone] ?? rest);
    qa.slerp(qb, position - index); // takes the shorter way round when q and -q mix
    pose[bone] = [qa.x, qa.y, qa.z, qa.w];
  }
  return pose;
}

/** Plays one motion at a time. Knows nothing about the avatar: it only yields poses. */
export class MotionPlayer {
  private motion: Motion | null = null;
  private time = 0;
  /** Whether to start over at the end. Can change while playing. */
  loop = false;

  get playing(): boolean {
    return this.motion !== null;
  }

  /**
   * Where the next `update` will sample the motion: a frame index that may fall
   * between two frames. Null when nothing plays.
   */
  get position(): number | null {
    return this.motion && Math.min(this.time * this.motion.fps, this.motion.frames.length - 1);
  }

  /** Index of the frame on show, or null when nothing plays. */
  get frame(): number | null {
    const position = this.position;
    return position === null ? null : Math.floor(position);
  }

  /** Starts `motion` from its first frame, replacing whatever was playing. */
  play(motion: Motion, options: { loop?: boolean } = {}): void {
    this.motion = motion;
    this.time = 0;
    this.loop = options.loop ?? false;
  }

  stop(): void {
    this.motion = null;
  }

  /** The pose to show now, then advances by `delta` seconds. Rest pose when nothing plays. */
  update(delta: number): Pose {
    if (!this.motion) return REST_POSE;
    const duration = motionDuration(this.motion);
    const pose = samplePose(this.motion, this.time);
    this.time += delta;
    if (this.time > duration) {
      if (this.loop && duration > 0) this.time %= duration;
      else if (!this.loop) this.motion = null;
    }
    return pose;
  }
}
