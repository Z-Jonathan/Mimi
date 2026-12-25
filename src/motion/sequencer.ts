import type { VRMHumanBoneName } from '@pixiv/three-vrm';
import { Quaternion } from 'three';
import { REST_POSE, type Pose } from '../avatar/restPose';
import { BROW_TAGS, HEAD_MOVEMENT_TAGS } from '../gloss/faceTags';
import type { Gloss, SignEntry } from '../gloss/gloss';
import { ease, posesBetween, REST_BLEND_FRAMES } from './blend';
import { FPS, type Clip, type FaceFrame } from './clip';
import { spellLetters, type FingerspellOptions } from './fingerspell';
import type { Segment, Timeline } from './timeline';

export class SequenceError extends Error {
  override name = 'SequenceError';
}

/** Blended frames between two signs: 4 between makes 5 steps, about 150 ms. */
const MIN_JOIN_FRAMES = 4;
/**
 * Joins that turn an arm a long way take longer, so that no arm joint turns
 * faster than this. The recorded signs mostly peak at 4 to 14 degrees a frame.
 * Provisional, to be checked by a signer.
 */
const MAX_JOIN_DEGREES_PER_FRAME = 15;
/** The steepest slope of `ease`. */
const EASE_PEAK = 1.5;

const ARM_BONES: readonly VRMHumanBoneName[] = [
  'leftUpperArm', 'leftLowerArm', 'leftHand',
  'rightUpperArm', 'rightLowerArm', 'rightHand',
];

export function missingSignsError(glosses: readonly string[]): SequenceError {
  const names = [...new Set(glosses)].join(', ');
  return new SequenceError(`Not in the sign dictionary: ${names}. To fingerspell a word, write it as fs:WORD.`);
}

function joinFrames(from: Pose, to: Pose): number {
  const read = (pose: Pose, bone: VRMHumanBoneName) =>
    new Quaternion().fromArray(pose[bone] ?? REST_POSE[bone] ?? [0, 0, 0, 1]).normalize();
  const turns = ARM_BONES.map((bone) => read(from, bone).angleTo(read(to, bone)));
  const degrees = (Math.max(...turns) * 180) / Math.PI;
  return Math.max(MIN_JOIN_FRAMES, Math.ceil((degrees * EASE_PEAK) / MAX_JOIN_DEGREES_PER_FRAME) - 1);
}

/** Names missing from a face frame count as 0. */
function blendFaces(a: FaceFrame, b: FaceFrame, t: number): FaceFrame {
  const face: FaceFrame = {};
  for (const name of Object.keys({ ...a, ...b })) {
    face[name] = (a[name] ?? 0) * (1 - t) + (b[name] ?? 0) * t;
  }
  return face;
}

/** The motion of one entry, trimmed to the sign itself. Segments count from its first frame. */
interface Part {
  frames: Pose[];
  clipFace: FaceFrame[];
  segments: Segment[];
}

function partOf(entry: SignEntry, clips: ReadonlyMap<string, Clip>, options: FingerspellOptions): Part {
  if ('fs' in entry) {
    const { frames, segments } = spellLetters(entry.fs, clips, options);
    return { frames, clipFace: frames.map(() => ({})), segments };
  }
  const clip = clips.get(entry.gloss);
  if (!clip) throw missingSignsError([entry.gloss]);
  const frames = clip.frames.slice(clip.in, clip.out + 1);
  return {
    frames,
    clipFace: clip.face?.slice(clip.in, clip.out + 1) ?? frames.map(() => ({})),
    segments: [{ gloss: clip.gloss, start: 0, end: frames.length - 1, reviewed: clip.reviewed }],
  };
}

/**
 * Tags that both set the brows, or both move the head, can't share a sign: how
 * they would combine is still to be settled with a signer (PLAN.md, Open questions).
 */
function checkFace({ signs, face }: Gloss): void {
  for (const { type, from, to } of face) {
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from > to || to >= signs.length) {
      throw new SequenceError(`${type} covers signs ${from} to ${to}, but the sentence has signs 0 to ${signs.length - 1}.`);
    }
  }
  for (const group of [BROW_TAGS, HEAD_MOVEMENT_TAGS]) {
    const tags = face.filter((f) => group.includes(f.type)).sort((a, b) => a.from - b.from || a.to - b.to);
    tags.forEach((tag, i) => {
      const next = tags[i + 1];
      if (next && next.from <= tag.to) {
        throw new SequenceError(`${tag.type} and ${next.type} can't cover the same sign yet.`);
      }
    });
  }
}

/**
 * Joins signs into one motion timeline. Every sentence starts and ends at rest.
 * `clips` must hold every sign and letter used; a missing one is an error.
 */
export function sequence(
  sentences: readonly Gloss[],
  clips: ReadonlyMap<string, Clip>,
  options: FingerspellOptions = {},
): Timeline {
  if (sentences.length === 0) throw new SequenceError('There is nothing to sign.');

  const frames: Pose[] = [{ ...REST_POSE }];
  const clipFace: FaceFrame[] = [{}];
  const segments: Segment[] = [];
  const faceTags: Timeline['faceTags'] = [];

  /** Blends from the last frame to the start of `part`, then adds `part`. */
  const append = (part: Part, blendFrames?: number): void => {
    const pose = frames[frames.length - 1]!;
    const face = clipFace[clipFace.length - 1]!;
    const count = blendFrames ?? joinFrames(pose, part.frames[0]!);
    frames.push(...posesBetween(pose, part.frames[0]!, count));
    for (let i = 1; i <= count; i++) {
      clipFace.push(blendFaces(face, part.clipFace[0]!, ease(i / (count + 1))));
    }
    const offset = frames.length;
    frames.push(...part.frames);
    clipFace.push(...part.clipFace);
    segments.push(...part.segments.map((s) => ({ ...s, start: s.start + offset, end: s.end + offset })));
  };

  for (const sentence of sentences) {
    const { signs, face } = sentence;
    if (signs.length === 0) throw new SequenceError('A sentence has no signs.');
    checkFace(sentence);
    const ranges = signs.map((entry, i) => {
      const part = partOf(entry, clips, options);
      append(part, i === 0 ? REST_BLEND_FRAMES : undefined);
      return { start: frames.length - part.frames.length, end: frames.length - 1 };
    });
    faceTags.push(...face.map(({ type, from, to }) => ({ type, start: ranges[from]!.start, end: ranges[to]!.end })));
    append({ frames: [{ ...REST_POSE }], clipFace: [{}], segments: [] }, REST_BLEND_FRAMES);
  }
  return { fps: FPS, frames, clipFace, faceTags, segments };
}
