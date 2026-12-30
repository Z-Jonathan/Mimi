// Ported from American-Sign-Language-Detection (MIT, see letterModel.json and
// data/LICENSES.md): `calc_landmark_list`, `pre_process_landmark` and the network.
import type { Hand, HandFrame, Point } from './handFrame';
import model from './letterModel.json';

/** The letter read from one camera image (PLAN.md, Letters). */
export interface LetterReading {
  /** Milliseconds, the same as the image's. */
  time: number;
  /** Null when there isn't exactly one hand, or when the letter isn't clear. */
  letter: string | null;
  /** The classifier's score for its best answer, 0–1, also when that wasn't clear enough. 0 if it wasn't asked. */
  confidence: number;
}

/** Below this, a letter is unclear. Provisional, to be set by testing with signers. */
export const MIN_CONFIDENCE = 0.9;

/** These move, so a single image can't show them. movingLetters.ts reads them. */
const MOVING_LETTERS: readonly string[] = ['J', 'Z'];

/**
 * The classifier's input: x and y in whole pixels from the wrist, scaled so that
 * the largest is 1. Null if all the points are in one place.
 */
export function prepareLandmarks(
  points: readonly (readonly [x: number, y: number, ...rest: number[]])[],
  width: number,
  height: number,
): number[] | null {
  const toPixel = (value: number, size: number): number => Math.min(Math.trunc(value * size), size - 1);
  const pixels = points.map(([x, y]) => [toPixel(x, width), toPixel(y, height)] as const);
  const [wristX, wristY] = pixels[0]!;
  const offsets = pixels.flatMap(([x, y]) => [x - wristX, y - wristY]);
  const largest = Math.max(...offsets.map(Math.abs));
  return largest === 0 ? null : offsets.map((v) => v / largest);
}

const mish = (x: number): number => x * Math.tanh(Math.log1p(Math.exp(x)));

function softmax(values: readonly number[]): number[] {
  const largest = Math.max(...values);
  const powers = values.map((v) => Math.exp(v - largest));
  const sum = powers.reduce((a, b) => a + b, 0);
  return powers.map((v) => v / sum);
}

/** One score per entry of `LABELS`. The scores add up to 1. */
export function scoreLetters(input: readonly number[]): number[] {
  let values = input;
  model.layers.forEach(({ weights, bias }, layer) => {
    const inputs = values;
    values = weights.map((row, i) => row.reduce((sum, w, j) => sum + w * inputs[j]!, bias[i]!));
    if (layer < model.layers.length - 1) values = values.map(mish);
  });
  return softmax(values);
}

export const LABELS: readonly string[] = model.labels;

/** The model only knows right hands. */
function asRightHand({ side, points }: Hand): readonly Point[] {
  return side === 'right' ? points : points.map(([x, y, z]) => [1 - x, y, z] as const);
}

/** Turns the classifier's scores into a letter, or into null if they aren't clear. */
export function pickLetter(scores: readonly number[]): { letter: string | null; confidence: number } {
  const confidence = Math.max(...scores);
  const best = LABELS[scores.indexOf(confidence)]!;
  const clear = confidence >= MIN_CONFIDENCE && !MOVING_LETTERS.includes(best);
  return { letter: clear ? best : null, confidence };
}

export function readLetter({ time, width, height, hands }: HandFrame): LetterReading {
  // Fingerspelling takes one hand. With two in view, we can't know which one is spelling.
  const input = hands.length === 1 ? prepareLandmarks(asRightHand(hands[0]!), width, height) : null;
  if (!input) return { time, letter: null, confidence: 0 };
  return { time, ...pickLetter(scoreLetters(input)) };
}
