import type { VRMHumanBoneName } from '@pixiv/three-vrm';
import { Quaternion, Vector3 } from 'three';

/** Quaternion as stored in every format: [x, y, z, w]. */
export type Quat = [number, number, number, number];

/** Local rotations of normalized humanoid bones, VRM 1.0 conventions. */
export type Pose = Partial<Record<VRMHumanBoneName, Quat>>;

function axisAngle(axis: [number, number, number], degrees: number): Quat {
  const q = new Quaternion().setFromAxisAngle(
    new Vector3(...axis).normalize(),
    (degrees * Math.PI) / 180,
  );
  return [q.x, q.y, q.z, q.w];
}

const Z: [number, number, number] = [0, 0, 1];
const Y: [number, number, number] = [0, 1, 0];

const ARM_DOWN_DEG = 70;
const ELBOW_BEND_DEG = 15;
const FINGER_CURL_DEG = 10;

const fingerCurl = (side: 'left' | 'right'): Pose => {
  const sign = side === 'left' ? -1 : 1;
  const pose: Pose = {};
  for (const finger of ['Index', 'Middle', 'Ring', 'Little']) {
    for (const seg of ['Proximal', 'Intermediate', 'Distal']) {
      pose[`${side}${finger}${seg}` as VRMHumanBoneName] = axisAngle(Z, sign * FINGER_CURL_DEG);
    }
  }
  return pose;
};

/**
 * Neutral pose between sentences: arms hanging, elbows slightly bent forward,
 * fingers loosely curled. This is a resting posture, not a sign.
 *
 * Normalized VRM 1.0 space: the avatar faces +Z, Y is up, its left arm points
 * along +X in the T-pose. Bones not listed stay at identity (T-pose).
 */
export const REST_POSE: Pose = {
  leftUpperArm: axisAngle(Z, -ARM_DOWN_DEG),
  rightUpperArm: axisAngle(Z, ARM_DOWN_DEG),
  leftLowerArm: axisAngle(Y, -ELBOW_BEND_DEG),
  rightLowerArm: axisAngle(Y, ELBOW_BEND_DEG),
  ...fingerCurl('left'),
  ...fingerCurl('right'),
};

/**
 * Converts a rotation from VRM 1.0 conventions to the model's normalized bone space.
 * three-vrm leaves VRM 0.x models facing -Z (rotated 180° about Y relative to 1.0),
 * so their rotations are conjugated by that turn: (x, y, z, w) → (-x, y, -z, w).
 */
export function toModelSpace(q: Quat, metaVersion: '0' | '1'): Quat {
  if (metaVersion === '1') return q;
  const [x, y, z, w] = q;
  return [-x, y, -z, w];
}
