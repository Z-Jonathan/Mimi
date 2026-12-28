/** Which of the signer's own hands it is, not the side of the screen. */
export type Side = 'left' | 'right';

/** [x, y, z]: x and y as fractions of the image size, z as relative depth. */
export type Point = readonly [x: number, y: number, z: number];

export interface Hand {
  side: Side;
  /** How sure MediaPipe is of `side`, 0–1. */
  score: number;
  /** 21 points in MediaPipe's order. 0 is the wrist. */
  points: readonly Point[];
}

/** The hands in one unmirrored camera image (PLAN.md, Hand landmarks). */
export interface HandFrame {
  /** Milliseconds. */
  time: number;
  /** Size of the camera image in pixels. */
  width: number;
  height: number;
  hands: readonly Hand[];
}

export const POINTS_PER_HAND = 21;

/** The part of MediaPipe's HandLandmarkerResult that we read. */
export interface RawHands {
  landmarks: readonly (readonly { x: number; y: number; z: number }[])[];
  handedness: readonly (readonly { categoryName: string; score: number }[])[];
}

/** MediaPipe names the subject's own hand, as long as the image isn't mirrored. */
function parseSide(name: string | undefined): Side {
  if (name === 'Left') return 'left';
  if (name === 'Right') return 'right';
  throw new Error(`The hand tracker returned an unknown hand side: ${String(name)}`);
}

export function toHandFrame(raw: RawHands, time: number, width: number, height: number): HandFrame {
  const hands = raw.landmarks.map((landmarks, i): Hand => {
    if (landmarks.length !== POINTS_PER_HAND) {
      throw new Error(`The hand tracker returned ${landmarks.length} points for a hand, not ${POINTS_PER_HAND}.`);
    }
    const side = raw.handedness[i]?.[0];
    return {
      side: parseSide(side?.categoryName),
      score: side!.score,
      points: landmarks.map(({ x, y, z }) => [x, y, z] as const),
    };
  });
  return { time, width, height, hands };
}
