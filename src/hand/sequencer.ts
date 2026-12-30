import { Vector3 } from 'three';
import { LETTERS, RELAXED, type HandPose } from './letters';
import { alongPath } from './path';
import { blend, toRotations, type Rotations } from './rig';
import { GAP } from './spelling';

/** Milliseconds. Provisional, to be set with a signer. */
export interface Timing {
  /** How long a letter is held, and how long the hand takes to change to it. */
  hold: number;
  change: number;
  /** Extra hold before a gap in the name, and at the end. */
  gap: number;
  last: number;
}
export const DEFAULT_TIMING: Timing = { hold: 600, change: 250, gap: 350, last: 500 };

/** A repeated letter slides this far to the signer's right, in palm lengths. A third one slides back. Provisional, as in src/motion/fingerspell.ts. */
const SLIDE = new Vector3(-0.22, 0, 0);

/** J and Z stand still for this share of the hold before and after they are drawn. */
const BEFORE_MOVE = 0.15;
const AFTER_MOVE = 0.45;

interface Step {
  /** Which item of the word this is. Null for the relaxed hand at the end. */
  index: number | null;
  /** How the hand arrives, and how it leaves. Only J and Z change in between. */
  from: Rotations;
  to: Rotations;
  move?: { at: (t: number) => Rotations; start: number; duration: number };
  /** When the hand starts to change to this step, and when it arrives. */
  start: number;
  arrive: number;
}

export interface Spelling {
  steps: readonly Step[];
  duration: number;
}

const ease = (t: number): number => t * t * (3 - 2 * t);

/** Throws if the letter has no pose, so that none is skipped. */
function letterPose(name: string): HandPose {
  const letter = LETTERS[name];
  if (!letter) throw new Error(`The letter ${name} has no pose yet.`);
  return letter.pose;
}

export interface PlanOptions {
  timing?: Partial<Timing>;
  /** Where the hand starts. Relaxed if not given. */
  from?: Rotations;
  /** For people who asked for less motion: the hand steps from letter to letter, and J and Z stay where they start. */
  still?: boolean;
  /** The review page passes its edited poses. */
  poseOf?: (letter: string) => HandPose;
}

/** Plans the letters and gaps in `items`, ending with the relaxed hand. Throws if a letter has no pose, so none is skipped. */
export function planSpelling(items: readonly string[], options: PlanOptions = {}): Spelling {
  const { from = toRotations(RELAXED), still = false, poseOf = letterPose } = options;
  const { hold, gap, last, ...timing } = { ...DEFAULT_TIMING, ...options.timing };
  const change = still ? 0 : timing.change;
  const steps: Step[] = [{ index: null, from, to: from, start: 0, arrive: 0 }];
  let time = 0;
  let previous: string | null = null;
  let aside = false;
  items.forEach((name, index) => {
    if (name === GAP) {
      time += gap;
      return;
    }
    const pose = poseOf(name);
    const path = LETTERS[name]?.path;
    const arrive = time + change;
    const repeated = name === previous;
    previous = name;
    if (path && !still) {
      // Repeating J or Z draws it again, so there is no slide.
      const at = alongPath(pose, path);
      const start = arrive + hold * BEFORE_MOVE;
      steps.push({ index, from: at(0), to: at(1), move: { at, start, duration: path.duration }, start: time, arrive });
      time = start + path.duration + hold * AFTER_MOVE;
      return;
    }
    aside = repeated && !aside;
    const rotations = toRotations(pose);
    if (aside) rotations.position.add(SLIDE);
    steps.push({ index, from: rotations, to: rotations, start: time, arrive });
    time = arrive + hold;
  });
  time += last;
  const relaxed = toRotations(RELAXED);
  steps.push({ index: null, from: relaxed, to: relaxed, start: time, arrive: time + 2 * change });
  return { steps, duration: time + 2 * change };
}

/** The hand at `time` milliseconds, and the letter it is making. */
export function handAt({ steps }: Spelling, time: number): { rotations: Rotations; index: number | null } {
  let i = steps.length - 1;
  while (i > 0 && steps[i]!.start > time) i--;
  const step = steps[i]!;
  const before = steps[i - 1];
  if (before && time < step.arrive) {
    const t = ease(Math.max(time - step.start, 0) / (step.arrive - step.start));
    return { rotations: blend(before.to, step.from, t), index: step.index };
  }
  const { move } = step;
  if (!move) return { rotations: step.to, index: step.index };
  return { rotations: move.at(Math.min(Math.max((time - move.start) / move.duration, 0), 1)), index: step.index };
}
