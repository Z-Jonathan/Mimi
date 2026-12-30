import type { Hand, HandFrame } from './handFrame';
import type { LetterReading } from './letterClassifier';

// J and Z are read from the path of a fingertip (PLAN.md, J and Z). All of the
// limits are provisional, to be set by testing with signers.

export type MovingLetter = 'J' | 'Z';

/** What one image adds to the reading of J and Z. */
export interface Drawing {
  /** Set once, when a letter has been finished. */
  letter: MovingLetter | null;
  /** Whether the fingertip is on its way, so that the handshape isn't a still letter. */
  drawing: boolean;
}

/** The path ends when the fingertip stays within `STILL_DISTANCE` palm lengths for this long. */
export const STILL_MS = 250;
export const STILL_DISTANCE = 0.1;
/** The handshape may be lost for this long, for instance because the image is blurred. */
export const MAX_LOST_MS = 150;
/** A path that takes longer than this isn't a letter. */
export const MAX_DRAWING_MS = 3000;
/** The smallest letter, as its longer side in palm lengths. */
export const MIN_SIZE = 0.5;
/** How far a path may be from the letter's, on average. The letter's own mean distance from its middle is about 1. */
export const MAX_DIFFERENCE = 0.25;

/** Points closer together than this, in palm lengths, are merged, so that a trembling hand adds no length. */
const MIN_STEP = 0.05;
/** The hand may first move to where the letter starts. This much of the path must be the letter itself. */
const MIN_LETTER_SHARE = 0.5;
/** A J must end this far to the side of where it began, as a share of its longer side. Otherwise it is only a line down. */
const MIN_HOOK = 0.2;
/** A J must be this much longer than a straight line between its ends. */
const MIN_BEND = 1.15;
const PATH_POINTS = 32;

type Vec = readonly [x: number, y: number];

const distance = (a: Vec, b: Vec): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

const FINGERS = { index: 5, middle: 9, ring: 13, little: 17 } as const;
type Finger = keyof typeof FINGERS;
const TIP: Record<MovingLetter, number> = { J: FINGERS.little + 3, Z: FINGERS.index + 3 };

/**
 * The letter this handshape could be drawing: J with only the little finger out,
 * Z with only the index finger. The thumb isn't checked. Depth is used, because
 * the finger can point at the camera.
 */
export function drawingHandshape({ points }: Hand, width: number, height: number): MovingLetter | null {
  const fromWrist = (i: number): number =>
    Math.hypot(
      (points[i]![0] - points[0]![0]) * width,
      (points[i]![1] - points[0]![1]) * height,
      (points[i]![2] - points[0]![2]) * width, // MediaPipe scales depth like x
    );
  /** The fingertip's distance from the wrist, compared to the middle joint's. */
  const reach = (finger: Finger): number => fromWrist(FINGERS[finger] + 3) / fromWrist(FINGERS[finger] + 1);
  const isOut = (finger: Finger): boolean => reach(finger) > 1.1;
  const isCurled = (finger: Finger): boolean => reach(finger) < 1;
  if (!isCurled('middle') || !isCurled('ring')) return null;
  if (isOut('little') && isCurled('index')) return 'J';
  if (isOut('index') && isCurled('little')) return 'Z';
  return null;
}

const pathLength = (path: readonly Vec[]): number =>
  path.reduce((sum, p, i) => (i === 0 ? 0 : sum + distance(path[i - 1]!, p)), 0);

/** `PATH_POINTS` points at equal steps along the path, moved to the origin and scaled to one size. */
function normalize(path: readonly Vec[]): Vec[] {
  const step = pathLength(path) / (PATH_POINTS - 1);
  const points: Vec[] = [path[0]!];
  let walked = 0;
  for (let i = 1; i < path.length; i++) {
    const [from, to] = [path[i - 1]!, path[i]!];
    const length = distance(from, to);
    while (length > 0 && points.length < PATH_POINTS && walked + length >= points.length * step - 1e-9) {
      const t = (points.length * step - walked) / length;
      points.push([from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t]);
    }
    walked += length;
  }
  const middle: Vec = [
    points.reduce((sum, p) => sum + p[0], 0) / points.length,
    points.reduce((sum, p) => sum + p[1], 0) / points.length,
  ];
  const size = points.reduce((sum, p) => sum + distance(p, middle), 0) / points.length;
  return points.map(([x, y]) => [(x - middle[0]) / size, (y - middle[1]) / size]);
}

/** A J as it is printed: a stem of length 1, then a hook of this radius, turning up by `turn` radians. */
const jPath = (radius: number, turn: number): Vec[] => [
  [0, 0],
  ...Array.from({ length: 17 }, (_, i): Vec => {
    const angle = (turn * i) / 16;
    return [radius * (Math.cos(angle) - 1), 1 + radius * Math.sin(angle)];
  }),
];

/** The letters as the signer sees them, x to the signer's right and y down, in several proportions. */
const LETTER_PATHS: Record<MovingLetter, readonly (readonly Vec[])[]> = {
  J: [0.25, 0.5, 0.8].flatMap((radius) => [0.75, 1].map((turn) => normalize(jPath(radius, turn * Math.PI)))),
  Z: [0.7, 1, 1.4].map((height) => normalize([[0, 0], [1, 0], [0, height], [1, height]])),
};

/** How far the path is from the letter's, 0 for the same shape. */
function difference(letter: MovingLetter, path: readonly Vec[]): number {
  const points = normalize(path);
  return Math.min(
    ...LETTER_PATHS[letter].map((l) => l.reduce((sum, p, i) => sum + distance(p, points[i]!), 0) / l.length),
  );
}

const longerSide = (path: readonly Vec[]): number => {
  const side = (axis: 0 | 1): number =>
    Math.max(...path.map((p) => p[axis])) - Math.min(...path.map((p) => p[axis]));
  return Math.max(side(0), side(1));
};

/** Whether the path bends, and ends to the signer's left of where it began. */
function hasHook(path: readonly Vec[]): boolean {
  const [start, end] = [path[0]!, path.at(-1)!];
  return start[0] - end[0] >= MIN_HOOK * longerSide(path) && pathLength(path) >= MIN_BEND * distance(start, end);
}

/**
 * Whether the path ends in this letter. It is in palm lengths, as the signer sees
 * it: x to the signer's right (to the left for a left hand, which draws mirrored),
 * y down.
 */
export function endsInLetter(letter: MovingLetter, path: readonly Vec[]): boolean {
  const total = pathLength(path);
  for (let start = 0; start < path.length - 1; start++) {
    const rest = path.slice(start);
    if (pathLength(rest) < total * MIN_LETTER_SHARE || longerSide(rest) < MIN_SIZE) return false;
    if (letter === 'J' && !hasHook(rest)) continue;
    if (difference(letter, rest) <= MAX_DIFFERENCE) return true;
  }
  return false;
}

/** The longest side of the palm, in pixels. */
function palmLength(at: (i: number) => Vec): number {
  return Math.max(distance(at(0), at(5)), distance(at(0), at(9)), distance(at(0), at(17)), distance(at(5), at(17)));
}

interface Trace {
  letter: MovingLetter;
  since: number;
  /** When the handshape was last seen. */
  seen: number;
  /** The fingertip's path in pixels of the unmirrored image. */
  path: Vec[];
  /** Where the fingertip was in the last `STILL_MS`. */
  recent: { time: number; tip: Vec }[];
  /** The longest palm so far. It looks shorter when it turns away from the camera. */
  palm: number;
  /** Images read as a right hand, minus those read as a left one. A turning hand can be misread for a moment. */
  rightness: number;
}

const startTrace = (letter: MovingLetter, time: number): Trace => ({
  letter, since: time, seen: time, path: [], recent: [], palm: 0, rightness: 0,
});

const NOTHING: Drawing = { letter: null, drawing: false };

/**
 * Reads J and Z. A letter is finished when the fingertip stops, or when the hand
 * goes on to another handshape. A path that isn't clearly the letter gives nothing.
 */
export class MovingLetterReader {
  #trace: Trace | null = null;

  /** Takes one image's hands, and the still letter read from them. */
  read({ time, width, height, hands }: HandFrame, still: LetterReading): Drawing {
    if (hands.length > 1) {
      // We can't know which hand is spelling.
      this.#trace = null;
      return NOTHING;
    }
    const hand = hands[0];
    const shape = hand ? drawingHandshape(hand, width, height) : null;

    let finished: MovingLetter | null = null;
    if (this.#trace && time - this.#trace.seen > MAX_LOST_MS) {
      finished = this.#finish(this.#trace);
      this.#trace = null;
    }
    if (this.#trace && shape !== this.#trace.letter) return { letter: null, drawing: this.#isDrawing(this.#trace) };
    if (!hand || !shape) return { letter: finished, drawing: false };

    // A J starts from a clear I. The Z handshape isn't a letter of its own.
    if (!this.#trace && shape === 'J' && still.letter !== 'I') return { letter: finished, drawing: false };
    const trace = (this.#trace ??= startTrace(shape, time));
    this.#add(trace, hand, time, width, height);

    if (time - trace.recent[0]!.time >= STILL_MS) {
      const tip = trace.recent.at(-1)!.tip;
      if (trace.recent.every((r) => distance(r.tip, tip) <= STILL_DISTANCE * trace.palm)) {
        finished = this.#finish(trace);
        // The next path starts here.
        this.#trace = startTrace(shape, time);
        this.#add(this.#trace, hand, time, width, height);
        return { letter: finished, drawing: false };
      }
      // Keep one image from before the window, so that it stays long enough.
      while (time - trace.recent[1]!.time >= STILL_MS) trace.recent.shift();
    }
    return { letter: finished, drawing: this.#isDrawing(trace) };
  }

  /** Forgets the path, for when the camera is turned off or the user is typing. */
  reset(): void {
    this.#trace = null;
  }

  #add(trace: Trace, hand: Hand, time: number, width: number, height: number): void {
    const at = (i: number): Vec => [hand.points[i]![0] * width, hand.points[i]![1] * height];
    const tip = at(TIP[trace.letter]);
    trace.seen = time;
    trace.palm = Math.max(trace.palm, palmLength(at));
    trace.rightness += hand.side === 'right' ? 1 : -1;
    const last = trace.path.at(-1);
    if (!last || distance(last, tip) >= MIN_STEP * trace.palm) trace.path.push(tip);
    trace.recent.push({ time, tip });
  }

  #isDrawing({ path, palm }: Trace): boolean {
    return longerSide(path) >= (MIN_SIZE / 2) * palm;
  }

  #finish({ letter, since, seen, path, palm, rightness }: Trace): MovingLetter | null {
    if (seen - since > MAX_DRAWING_MS + STILL_MS) return null;
    // In the unmirrored image, the signer's right is on the left.
    const right = rightness >= 0 ? -1 : 1;
    const seenBySigner = path.map(([x, y]): Vec => [(right * x) / palm, y / palm]);
    return endsInLetter(letter, seenBySigner) ? letter : null;
  }
}
