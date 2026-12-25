import type { VRMHumanBoneName } from '@pixiv/three-vrm';
import { Quaternion, Vector3 } from 'three';
import type { FaceTag } from '../gloss/faceTags';
import type { FaceFrame } from '../motion/clip';
import type { Timeline } from '../motion/timeline';
import type { FaceMapping, FaceTarget } from './faceMapping';
import { REST_POSE, type Pose, type Quat } from './restPose';

/** The parts of a timeline that move the face and head. */
export type FaceMotion = Pick<Timeline, 'fps' | 'clipFace' | 'faceTags'>;

/**
 * Frames a tag takes to ramp in before its first sign, and out after its last.
 * The same length as the shortest join between signs, so that back-to-back tags
 * cross over evenly.
 */
const RAMP_FRAMES = 5;

/**
 * How each tag moves the head, as degrees of pitch: forward is positive.
 * Every number here is a draft, to be confirmed by a signer (PLAN.md, Facial grammar).
 */
const HEAD_PITCH: Partial<Record<FaceTag, number>> = {
  'yes-no-question': 6,
  'wh-question': 10,
  topic: -5,
};
const SHAKE = { degrees: 12, perSecond: 2 };
const NOD = { degrees: 10, perSecond: 2 };

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);

/** A tag at work at one moment. */
export interface ActiveTag {
  type: FaceTag;
  /** 0 to 1, following the ramps. */
  strength: number;
  /** Seconds since the tag began to ramp in. */
  seconds: number;
}

/** The tags at work at `position`, a frame index that may fall between two frames. */
export function activeTags({ fps, faceTags }: FaceMotion, position: number): ActiveTag[] {
  return faceTags.flatMap(({ type, start, end }) => {
    const outside = Math.max(start - position, position - end, 0);
    const t = 1 - outside / RAMP_FRAMES;
    if (t <= 0) return [];
    return [{ type, strength: t * t * (3 - 2 * t), seconds: (position - start + RAMP_FRAMES) / fps }];
  });
}

/**
 * Adds the tags' head movement to the pose's own neck and head rotations, half
 * on each bone. Shakes and nods add on top of the head posture.
 */
export function addHeadMovement(pose: Pose, tags: readonly ActiveTag[]): Pose {
  let pitch = 0;
  let yaw = 0;
  for (const { type, strength, seconds } of tags) {
    pitch += strength * (HEAD_PITCH[type] ?? 0);
    if (type === 'negation') {
      yaw += strength * SHAKE.degrees * Math.sin(2 * Math.PI * SHAKE.perSecond * seconds);
    }
    if (type === 'affirmation') {
      pitch += strength * NOD.degrees * 0.5 * (1 - Math.cos(2 * Math.PI * NOD.perSecond * seconds));
    }
  }
  if (pitch === 0 && yaw === 0) return pose;

  const half = Math.PI / 180 / 2;
  const turn = new Quaternion()
    .setFromAxisAngle(X, pitch * half)
    .multiply(new Quaternion().setFromAxisAngle(Y, yaw * half));
  const turned = (bone: VRMHumanBoneName): Quat =>
    new Quaternion().fromArray(pose[bone] ?? REST_POSE[bone] ?? [0, 0, 0, 1]).multiply(turn).toArray() as Quat;
  return { ...pose, neck: turned('neck'), head: turned('head') };
}

/** Weights from 0 to 1 for everything the face file names. Unused ones are 0, so the face resets. */
export interface FaceWeights {
  morphs: Map<string, number>;
  expressions: Map<string, number>;
}

/** The avatar's face at `position`. Pass no motion for a neutral face. */
export function faceWeights(mapping: FaceMapping, motion: FaceMotion | null, position: number): FaceWeights {
  const weights: FaceWeights = { morphs: new Map(), expressions: new Map() };
  const add = (targets: readonly FaceTarget[] | undefined, strength: number): void => {
    for (const target of targets ?? []) {
      const [map, name] =
        'morph' in target ? [weights.morphs, target.morph] : [weights.expressions, target.expression];
      map.set(name, Math.min((map.get(name) ?? 0) + target.weight * strength, 1));
    }
  };
  for (const targets of [...Object.values(mapping.tags), ...Object.values(mapping.arkit)]) add(targets, 0);
  if (!motion) return weights;

  for (const { type, strength } of activeTags(motion, position)) add(mapping.tags[type], strength);

  const last = motion.clipFace.length - 1;
  if (last < 0) return weights;
  const at = Math.min(Math.max(position, 0), last);
  const index = Math.floor(at);
  const a: FaceFrame = motion.clipFace[index]!;
  const b: FaceFrame = motion.clipFace[Math.min(index + 1, last)]!;
  for (const name of Object.keys({ ...a, ...b })) {
    const t = at - index;
    add(mapping.arkit[name], (a[name] ?? 0) * (1 - t) + (b[name] ?? 0) * t);
  }
  return weights;
}
