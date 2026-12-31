// The ASL one-handed alphabet as joint angles, for the hand on the landing page.
//
// These handshapes are hand-made drafts. None counts as correct until a fluent
// signer has approved it, so every letter says `reviewed: false`. Tune them on
// /hand-review.html (dev server only) and paste the exported pose back here.
//
// Every letter is a right hand, seen by someone facing the signer: with the
// palm toward the viewer, the thumb is on the viewer's right.

/** Bends in degrees, from straight. Positive curls toward the palm. */
export interface FingerAngles {
  knuckle: number;
  middle: number;
  end: number;
  /** Sideways lean at the knuckle. Positive leans toward the thumb. */
  spread: number;
}

/** In degrees. All zero is a thumb held out beside the palm, at about 40° to the fingers. */
export interface ThumbAngles {
  /** At the base, in the plane of the palm. Positive moves away from the fingers. */
  swing: number;
  /** At the base, out in front of the palm. */
  forward: number;
  /** Turn about the thumb's own length, which decides where its other joints bend to. */
  roll: number;
  middle: number;
  end: number;
}

/** Orientation of the whole hand in degrees, applied in this order. All zero is fingers up, palm to the viewer. */
export interface WristAngles {
  /** About the length of the hand. Positive turns the palm to the viewer's right, the signer's left. */
  twist: number;
  /** Positive tips the fingers toward the viewer. */
  pitch: number;
  /** In the plane of the screen. Positive leans the fingers to the viewer's right. */
  tilt: number;
}

export interface HandPose {
  thumb: ThumbAngles;
  index: FingerAngles;
  middle: FingerAngles;
  ring: FingerAngles;
  little: FingerAngles;
  wrist: WristAngles;
  /** Where the wrist is, in palm lengths from its usual place: right, up, toward the viewer. */
  position: readonly [x: number, y: number, z: number];
}

/** A letter that a fingertip draws in the air, from the letter's own pose. */
export interface LetterPath {
  finger: 'index' | 'little';
  /** Milliseconds. */
  duration: number;
  /** Straight lines with a short stop at each corner, instead of one smooth curve. */
  corners: boolean;
  keys: readonly {
    /** Share of the duration, up to 1. */
    at: number;
    /** Where the fingertip is, in palm lengths from where it started: right, up, toward the viewer. */
    tip: readonly [x: number, y: number, z: number];
    wrist: WristAngles;
  }[];
}

export interface Letter {
  pose: HandPose;
  path?: LetterPath;
  /** Only a fluent signer's approval may change this. */
  reviewed: boolean;
}

export const ALPHABET = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'] as const;

const finger = (knuckle: number, middle: number, end: number, spread = 0): FingerAngles => ({ knuckle, middle, end, spread });
const thumb = (swing: number, forward: number, roll: number, middle: number, end: number): ThumbAngles => ({ swing, forward, roll, middle, end });
const STRAIGHT = finger(0, 0, 0);
const FIST = finger(85, 100, 60);
/** Bent over the thumb. */
const DRAPED = finger(76, 80, 15);
const UPRIGHT: WristAngles = { twist: 0, pitch: 0, tilt: 0 };
/** Fingers to the signer's left, palm to the signer. */
const ACROSS: WristAngles = { twist: 179, pitch: 11, tilt: 84 };
const POINTING: WristAngles = { twist: 0, pitch: 38, tilt: 0 };

/** A letter is a fist with its fingers up and palm to the viewer, except for what is given. */
const draft = (pose: Partial<HandPose> & Pick<HandPose, 'thumb'>, path?: LetterPath): Letter => ({
  pose: { index: FIST, middle: FIST, ring: FIST, little: FIST, wrist: UPRIGHT, position: [0, 0, 0], ...pose },
  ...(path && { path }),
  reviewed: false,
});

/** The relaxed hand between words. Not a letter. */
export const RELAXED: HandPose = {
  thumb: thumb(-8, 22, 0, 14, 12),
  index: finger(14, 20, 10, 3),
  middle: finger(20, 25, 13),
  ring: finger(25, 29, 15, -3),
  little: finger(28, 30, 16, -7),
  wrist: { twist: 18, pitch: 4, tilt: 4 },
  position: [0, 0, 0],
};

/** All 26. J and Z are drawn in the air, so their pose is only where they start. */
export const LETTERS: Readonly<Record<string, Letter>> = {
  A: draft({ thumb: thumb(-10, 16, -5, 33, 7) }),
  B: draft({ thumb: thumb(-25, 19, -5, 62, 65), index: STRAIGHT, middle: STRAIGHT, ring: STRAIGHT, little: STRAIGHT }),
  C: draft({
    thumb: thumb(-10, 73, -31, 15, 48),
    index: finger(35, 45, 30, -3), middle: finger(35, 45, 30), ring: finger(35, 45, 30, 3), little: finger(35, 45, 30, 6),
    wrist: { twist: 63, pitch: 6, tilt: 0 },
  }),
  D: draft({
    thumb: thumb(8, 53, 34, 54, 44),
    index: STRAIGHT, middle: finger(70, 75, 45), ring: finger(72, 77, 45), little: finger(72, 76, 42, 4),
    wrist: { twist: 15, pitch: 0, tilt: 0 },
  }),
  E: draft({
    thumb: thumb(-15, 35, 11, 62, 61),
    index: finger(45, 105, 35), middle: finger(45, 105, 35), ring: finger(45, 105, 35), little: finger(42, 100, 35, 2),
  }),
  F: draft({
    thumb: thumb(11, 43, 37, 43, 40),
    index: finger(62, 65, 35), middle: finger(4, 4, 3, 1), ring: finger(2, 3, 3, -8), little: finger(2, 3, 3, -17),
    wrist: { twist: 10, pitch: 0, tilt: 0 },
  }),
  G: draft({ thumb: thumb(-12, 8, -10, 20, 17), index: STRAIGHT, wrist: ACROSS, position: [-0.8, 0.85, 0] }),
  H: draft({
    thumb: thumb(-20, 38, 13, 55, 18),
    index: finger(0, 0, 0, -3), middle: finger(0, 0, 0, 2),
    wrist: ACROSS, position: [-0.88, 0.85, 0],
  }),
  I: draft({ thumb: thumb(-12, 45, 6, 48, 33), little: finger(0, 0, 0, -4) }),
  // The little finger draws a J as the signer sees it, so the viewer sees it hook to their right.
  // The forearm turns the palm from the viewer round to the signer.
  J: draft(
    { thumb: thumb(-12, 45, 6, 48, 33), little: finger(0, 0, 0, -4), position: [0.1, 0.33, 0] },
    {
      finger: 'little', duration: 750, corners: false,
      keys: [
        { at: 0.35, tip: [0, -0.4, 0.4], wrist: { twist: 5, pitch: 32, tilt: 0 } },
        { at: 0.65, tip: [0.08, -0.72, 0.5], wrist: { twist: 45, pitch: 42, tilt: 4 } },
        { at: 0.85, tip: [0.35, -0.8, 0.45], wrist: { twist: 105, pitch: 36, tilt: 10 } },
        { at: 1, tip: [0.62, -0.55, 0.3], wrist: { twist: 150, pitch: 22, tilt: 14 } },
      ],
    },
  ),
  K: draft({ thumb: thumb(-17, 9, 4, 44, 7), index: finger(0, 0, 0, 4), middle: finger(42, 5, 3, -4) }),
  L: draft({ thumb: thumb(16, 4, 0, -6, -10), index: STRAIGHT, position: [-0.2, 0, 0] }),
  M: draft({ thumb: thumb(-33, 18, 3, 62, 33), index: DRAPED, middle: DRAPED, ring: DRAPED }),
  N: draft({ thumb: thumb(-18, 17, 7, 62, 27), index: DRAPED, middle: DRAPED }),
  O: draft({
    thumb: thumb(0, 68, -1, 34, 36),
    index: finger(62, 60, 35, -4), middle: finger(62, 60, 35), ring: finger(61, 60, 35, 5), little: finger(55, 52, 30, 11),
    wrist: { twist: 55, pitch: 4, tilt: 0 },
  }),
  P: draft({
    thumb: thumb(-17, 9, 4, 44, 7),
    index: finger(0, 0, 0, 4), middle: finger(42, 5, 3, -4),
    wrist: { twist: 134, pitch: 32, tilt: 120 }, position: [-0.65, 1.45, 0],
  }),
  Q: draft({
    thumb: thumb(-12, 8, -10, 20, 17),
    index: STRAIGHT,
    wrist: { twist: 183, pitch: 18, tilt: 171 }, position: [0, 1.85, 0],
  }),
  R: draft({ thumb: thumb(-21, 38, 13, 56, 17), index: finger(10, 0, 0, -12), middle: finger(0, 3, 3, 12) }),
  S: draft({ thumb: thumb(-14, 43, 1, 34, 41) }),
  T: draft({ thumb: thumb(-19, 25, -13, 51, -6), index: DRAPED }),
  U: draft({ thumb: thumb(-21, 39, 12, 56, 16), index: finger(0, 0, 0, -3), middle: finger(0, 0, 0, 2) }),
  V: draft({ thumb: thumb(-22, 39, 12, 53, 20), index: finger(0, 0, 0, 10), middle: finger(0, 0, 0, -10) }),
  W: draft({
    thumb: thumb(-22, 56, 10, 62, 25),
    index: finger(0, 0, 0, 12), middle: STRAIGHT, ring: finger(0, 0, 0, -12), little: finger(62, 72, 40, 4),
  }),
  X: draft({ thumb: thumb(-16, 37, 14, 46, 32), index: finger(12, 88, 52) }),
  Y: draft({ thumb: thumb(14, 6, 0, -4, -10), little: finger(0, 0, 0, -16), position: [-0.1, 0, 0] }),
  // The index finger draws a Z as the signer sees it, so the viewer sees it reversed.
  Z: draft(
    { thumb: thumb(-16, 37, 14, 46, 32), index: STRAIGHT, wrist: POINTING, position: [0.4, 0.5, -0.3] },
    {
      finger: 'index', duration: 950, corners: true,
      keys: [
        { at: 0.3, tip: [-0.9, 0, 0], wrist: POINTING },
        { at: 0.7, tip: [0, -0.75, 0], wrist: POINTING },
        { at: 1, tip: [-0.9, -0.75, 0], wrist: POINTING },
      ],
    },
  ),
};
