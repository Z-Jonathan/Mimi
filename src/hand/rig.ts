import { Quaternion, Vector3 } from 'three';
import type { HandPose } from './letters';

// A right hand with MediaPipe's 21 points. Lengths are in palm lengths (wrist to
// middle knuckle). x is the viewer's right, y is up, z is toward the viewer.
// Positions always come from the bones, so no pose or blend can stretch a finger.

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'little'] as const;
export type Finger = (typeof FINGERS)[number];

interface FingerBones {
  /** The first joint, seen from the wrist. */
  base: Vector3;
  /** Direction of the straight finger. */
  along: Vector3;
  lengths: readonly [number, number, number];
}

/** Typical adult proportions, not taken from one person. The knuckles form a slight arch. */
export const BONES: Readonly<Record<Finger, FingerBones>> = {
  thumb: { base: new Vector3(0.24, 0.2, 0.08), along: new Vector3(0.65, 0.76, 0).normalize(), lengths: [0.45, 0.32, 0.26] },
  index: { base: new Vector3(0.27, 0.96, 0), along: new Vector3(0, 1, 0), lengths: [0.46, 0.27, 0.22] },
  middle: { base: new Vector3(0.05, 1, -0.03), along: new Vector3(0, 1, 0), lengths: [0.51, 0.31, 0.23] },
  ring: { base: new Vector3(-0.16, 0.93, -0.01), along: new Vector3(0, 1, 0), lengths: [0.47, 0.3, 0.23] },
  little: { base: new Vector3(-0.35, 0.81, 0.04), along: new Vector3(0, 1, 0), lengths: [0.36, 0.21, 0.2] },
};

export const POINT_COUNT = 21;
/** MediaPipe's number for a finger's first joint. The next three points follow it. */
export const firstPoint = (finger: Finger): number => 1 + 4 * FINGERS.indexOf(finger);

/** A pose as quaternions, the form that is blended. */
export interface Rotations {
  wrist: Quaternion;
  position: Vector3;
  /** Three joints per finger, from the base out. Each is relative to the bone before it. */
  joints: Readonly<Record<Finger, readonly [Quaternion, Quaternion, Quaternion]>>;
}

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const TO_THUMB = new Vector3(0, 0, -1);
/** Turning about this lifts the thumb straight out in front of the palm. */
const THUMB_FORWARD = BONES.thumb.along.clone().cross(Z);

const turn = (axis: Vector3, degrees: number): Quaternion => new Quaternion().setFromAxisAngle(axis, (degrees * Math.PI) / 180);

export function toRotations(pose: HandPose): Rotations {
  const { thumb, wrist } = pose;
  const bend = (finger: Exclude<Finger, 'thumb'>): [Quaternion, Quaternion, Quaternion] => {
    const { knuckle, middle, end, spread } = pose[finger];
    return [turn(TO_THUMB, spread).multiply(turn(X, knuckle)), turn(X, middle), turn(X, end)];
  };
  return {
    wrist: turn(TO_THUMB, wrist.tilt).multiply(turn(X, wrist.pitch)).multiply(turn(Y, wrist.twist)),
    position: new Vector3(...pose.position),
    joints: {
      thumb: [
        turn(TO_THUMB, thumb.swing).multiply(turn(THUMB_FORWARD, thumb.forward)).multiply(turn(BONES.thumb.along, thumb.roll)),
        turn(Z, thumb.middle),
        turn(Z, thumb.end),
      ],
      index: bend('index'),
      middle: bend('middle'),
      ring: bend('ring'),
      little: bend('little'),
    },
  };
}

/** The pose `t` (0–1) of the way from `a` to `b`. */
export function blend(a: Rotations, b: Rotations, t: number): Rotations {
  const mix = (finger: Finger): [Quaternion, Quaternion, Quaternion] => {
    const [from, to] = [a.joints[finger], b.joints[finger]];
    return [from[0].clone().slerp(to[0], t), from[1].clone().slerp(to[1], t), from[2].clone().slerp(to[2], t)];
  };
  return {
    wrist: a.wrist.clone().slerp(b.wrist, t),
    position: a.position.clone().lerp(b.position, t),
    joints: { thumb: mix('thumb'), index: mix('index'), middle: mix('middle'), ring: mix('ring'), little: mix('little') },
  };
}

/** The 21 points, in MediaPipe's order. */
export function toPoints({ wrist, position, joints }: Rotations): Vector3[] {
  const points = [position.clone()];
  for (const finger of FINGERS) {
    const { base, along, lengths } = BONES[finger];
    const turned = wrist.clone();
    let at = base.clone().applyQuaternion(wrist).add(position);
    points.push(at);
    joints[finger].forEach((joint, i) => {
      turned.multiply(joint);
      at = along.clone().multiplyScalar(lengths[i]!).applyQuaternion(turned).add(at);
      points.push(at);
    });
  }
  return points;
}
