import type { VRMHumanBoneName } from '@pixiv/three-vrm';

const SIDES = ['left', 'right'] as const;
const THUMB_SEGMENTS = ['Metacarpal', 'Proximal', 'Distal'] as const;
const FINGERS = ['Index', 'Middle', 'Ring', 'Little'] as const;
const FINGER_SEGMENTS = ['Proximal', 'Intermediate', 'Distal'] as const;

/**
 * All 15 finger bones per hand (VRM 1.0 names). An avatar without every one of
 * these can't form ASL handshapes, so loading it fails (see PLAN.md, Avatar requirements).
 */
export const REQUIRED_FINGER_BONES: readonly VRMHumanBoneName[] = SIDES.flatMap((side) => [
  ...THUMB_SEGMENTS.map((seg) => `${side}Thumb${seg}` as VRMHumanBoneName),
  ...FINGERS.flatMap((finger) =>
    FINGER_SEGMENTS.map((seg) => `${side}${finger}${seg}` as VRMHumanBoneName),
  ),
]);

/** Returns the required finger bones the avatar lacks, in a stable order. */
export function findMissingFingerBones(
  hasBone: (name: VRMHumanBoneName) => boolean,
): VRMHumanBoneName[] {
  return REQUIRED_FINGER_BONES.filter((name) => !hasBone(name));
}
