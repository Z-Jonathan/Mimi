import type { VRMHumanBoneName } from '@pixiv/three-vrm';
import { Quaternion, Vector3 } from 'three';
import { samplePose } from '../avatar/motionPlayer';
import { REST_POSE, type Pose, type Quat } from '../avatar/restPose';
import { posesBetween, REST_BLEND_FRAMES } from './blend';
import { FPS, type Clip } from './clip';
import type { Segment, Timeline } from './timeline';

/** Provisional. The default speed is to be set with a signer (PLAN.md, Open questions). */
export const DEFAULT_LETTERS_PER_SECOND = 2;
export const MIN_LETTERS_PER_SECOND = 0.5;
export const MAX_LETTERS_PER_SECOND = 6;

/**
 * How a doubled letter is shown: the held handshape slides outward, or dips and
 * comes back. Which one to use, and when, is still to be confirmed by a signer.
 */
export const DOUBLE_LETTER_STYLES = ['slide', 'bounce'] as const;
export type DoubleLetterStyle = (typeof DOUBLE_LETTER_STYLES)[number];

export interface FingerspellOptions {
  lettersPerSecond?: number;
  doubles?: DoubleLetterStyle;
}

export class FingerspellError extends Error {
  override name = 'FingerspellError';
}

/** Share of a letter's time spent changing handshape, and its upper limit in frames. */
const CHANGE_SHARE = 0.4;
const MAX_CHANGE_FRAMES = 6;

const SLIDE = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (-12 * Math.PI) / 180);
const BOUNCE = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), (8 * Math.PI) / 180);

/** Splits a word into letters. Throws on anything outside A-Z, so nothing is skipped silently. */
export function lettersOf(word: string): string[] {
  const letters = [...word.trim().toUpperCase()];
  if (letters.length === 0) throw new FingerspellError('Type a word to fingerspell.');
  const bad = [...new Set(letters.filter((c) => !/^[A-Z]$/.test(c)))];
  if (bad.length > 0) {
    const names = bad.map((c) => (/\s/.test(c) ? 'a space' : `"${c}"`)).join(', ');
    throw new FingerspellError(`Can't fingerspell "${word.trim()}": only the letters A-Z have clips, not ${names}.`);
  }
  return letters;
}

export const letterGloss = (letter: string): string => `FS-${letter}`;

/** Swings the right arm about the shoulder while the hand keeps facing the same way. */
function swingArm(pose: Pose, swing: Quaternion): Pose {
  const read = (bone: VRMHumanBoneName) =>
    new Quaternion().fromArray(pose[bone] ?? REST_POSE[bone] ?? [0, 0, 0, 1]);
  const upper = read('rightUpperArm');
  const lower = read('rightLowerArm');
  const facing = upper.clone().multiply(lower).multiply(read('rightHand'));
  const swung = swing.clone().multiply(upper);
  const hand = swung.clone().multiply(lower).invert().multiply(facing);
  return { ...pose, rightUpperArm: swung.toArray() as Quat, rightHand: hand.toArray() as Quat };
}

const samePose = (a: Pose, b: Pose): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * The letters of `word` joined together, from the first letter's handshape to
 * the last one's, with no way in from rest or back.
 * `clips` maps glosses (`FS-A` … `FS-Z`) to letter clips.
 *
 * Still letters take 1 / lettersPerSecond each. J and Z play their whole
 * movement, so they take longer.
 */
export function spellLetters(
  word: string,
  clips: ReadonlyMap<string, Clip>,
  options: FingerspellOptions = {},
): Pick<Timeline, 'frames' | 'segments'> {
  const { lettersPerSecond: speed = DEFAULT_LETTERS_PER_SECOND, doubles = 'slide' } = options;
  if (!(speed >= MIN_LETTERS_PER_SECOND && speed <= MAX_LETTERS_PER_SECOND)) {
    throw new FingerspellError(
      `Speed must be ${MIN_LETTERS_PER_SECOND} to ${MAX_LETTERS_PER_SECOND} letters per second, got ${speed}.`,
    );
  }
  const letters = lettersOf(word);
  const letterFrames = Math.round(FPS / speed);
  const changeFrames = Math.min(Math.round(letterFrames * CHANGE_SHARE), MAX_CHANGE_FRAMES);

  const frames: Pose[] = [];
  const segments: Segment[] = [];

  let slides = 0;
  letters.forEach((letter, i) => {
    const gloss = letterGloss(letter);
    const clip = clips.get(gloss);
    if (!clip) throw new FingerspellError(`There is no clip for the letter ${letter} (${gloss}).`);

    const sign = clip.frames.slice(clip.in, clip.out + 1);
    const first = sign[0]!;
    const moves = sign.some((pose) => !samePose(pose, first));
    // A moving letter is doubled by making its movement twice.
    const doubled = !moves && letters[i - 1] === letter;
    slides = doubled && doubles === 'slide' ? slides + 1 : 0;

    let held = first;
    for (let n = 0; n < slides; n++) held = swingArm(held, SLIDE);
    const via = doubled && doubles === 'bounce' ? swingArm(held, BOUNCE) : undefined;
    if (i > 0) frames.push(...posesBetween(frames[frames.length - 1]!, held, changeFrames, via));

    const start = frames.length;
    if (moves) {
      const seconds = (((sign.length - 1) / FPS) * DEFAULT_LETTERS_PER_SECOND) / speed;
      const count = Math.max(Math.round(seconds * FPS), 1);
      for (let f = 0; f <= count; f++) {
        frames.push(samplePose({ fps: sign.length - 1, frames: sign }, f / count));
      }
    } else {
      for (let f = changeFrames; f < letterFrames; f++) frames.push(held);
    }
    segments.push({ gloss, start, end: frames.length - 1, reviewed: clip.reviewed });
  });

  return { frames, segments };
}

/** Spells `word` on its own, as a motion timeline that starts and ends at rest. */
export function fingerspell(
  word: string,
  clips: ReadonlyMap<string, Clip>,
  options: FingerspellOptions = {},
): Timeline {
  const spelled = spellLetters(word, clips, options);
  const frames: Pose[] = [
    { ...REST_POSE },
    ...posesBetween(REST_POSE, spelled.frames[0]!, REST_BLEND_FRAMES),
    ...spelled.frames,
    ...posesBetween(spelled.frames[spelled.frames.length - 1]!, REST_POSE, REST_BLEND_FRAMES),
    { ...REST_POSE },
  ];
  const offset = 1 + REST_BLEND_FRAMES;
  const segments = spelled.segments.map((s) => ({ ...s, start: s.start + offset, end: s.end + offset }));
  return { fps: FPS, frames, clipFace: frames.map(() => ({})), faceTags: [], segments };
}
