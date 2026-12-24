import { VRMHumanBoneList, type VRMHumanBoneName } from '@pixiv/three-vrm';
import type { Pose } from '../avatar/restPose';

/** Every clip and timeline runs at this rate (PLAN.md, Conventions). */
export const FPS = 30;

/** ARKit blendshape name → weight, for one frame. */
export type FaceFrame = Record<string, number>;

/** One dictionary entry (PLAN.md, Dictionary clip). */
export interface Clip {
  gloss: string;
  fps: typeof FPS;
  frames: Pose[];
  /** One entry per frame, when present. */
  face?: FaceFrame[];
  /** First and last frames of the sign itself, both inclusive. */
  in: number;
  out: number;
  source: string;
  sourceId: string;
  reviewed: boolean;
  reviewedBy: string | null;
  reviewedOn: string | null;
  reviewNotes: string;
}

export class ClipError extends Error {
  override name = 'ClipError';
}

/** How far a quaternion's length may be from 1 (allows for rounding in the JSON). */
const UNIT_TOLERANCE = 1e-3;

const KNOWN_BONES: ReadonlySet<string> = new Set(VRMHumanBoneList);

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const isNonEmptyString = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

function parseFrame(value: unknown, at: string): Pose {
  if (!isObject(value)) throw new ClipError(`${at} must be an object`);
  const pose: Pose = {};
  for (const [bone, q] of Object.entries(value)) {
    if (!KNOWN_BONES.has(bone)) {
      throw new ClipError(`${at}: "${bone}" is not a VRM 1.0 humanoid bone`);
    }
    if (!Array.isArray(q) || q.length !== 4 || !q.every(isFiniteNumber)) {
      throw new ClipError(`${at}.${bone} must be four numbers [x, y, z, w]`);
    }
    const [x, y, z, w] = q as [number, number, number, number];
    const length = Math.hypot(x, y, z, w);
    if (Math.abs(length - 1) > UNIT_TOLERANCE) {
      throw new ClipError(`${at}.${bone} must be a unit quaternion (its length is ${length.toFixed(4)})`);
    }
    pose[bone as VRMHumanBoneName] = [x, y, z, w];
  }
  return pose;
}

function parseFaceFrame(value: unknown, at: string): FaceFrame {
  if (!isObject(value)) throw new ClipError(`${at} must be an object`);
  const face: FaceFrame = {};
  for (const [name, weight] of Object.entries(value)) {
    if (!isFiniteNumber(weight) || weight < 0 || weight > 1) {
      throw new ClipError(`${at}.${name} must be a number from 0 to 1`);
    }
    face[name] = weight;
  }
  return face;
}

/** Validates a dictionary clip. Throws a ClipError that names the first problem. */
export function parseClip(json: unknown): Clip {
  if (!isObject(json)) throw new ClipError('clip must be a JSON object');

  const { gloss, source, sourceId, reviewed, reviewNotes } = json;
  if (!isNonEmptyString(gloss)) throw new ClipError('"gloss" must be a non-empty string');
  if (json.fps !== FPS) throw new ClipError(`"fps" must be ${FPS}, got ${JSON.stringify(json.fps)}`);

  if (!Array.isArray(json.frames) || json.frames.length === 0) {
    throw new ClipError('"frames" must be a non-empty array');
  }
  const frames = json.frames.map((f, i) => parseFrame(f, `frames[${i}]`));

  let face: FaceFrame[] | undefined;
  if (json.face !== undefined) {
    if (!Array.isArray(json.face) || json.face.length !== frames.length) {
      throw new ClipError(`"face" must have one entry per frame (${frames.length})`);
    }
    face = json.face.map((f, i) => parseFaceFrame(f, `face[${i}]`));
  }

  const first = json.in;
  const last = json.out;
  if (
    !isFiniteNumber(first) || !Number.isInteger(first) ||
    !isFiniteNumber(last) || !Number.isInteger(last) ||
    first < 0 || first > last || last >= frames.length
  ) {
    throw new ClipError(`"in" and "out" must be frame indices with 0 <= in <= out <= ${frames.length - 1}`);
  }

  if (!isNonEmptyString(source)) throw new ClipError('"source" must be a non-empty string');
  if (typeof sourceId !== 'string') throw new ClipError('"sourceId" must be a string');
  if (typeof reviewed !== 'boolean') throw new ClipError('"reviewed" must be true or false');
  if (typeof reviewNotes !== 'string') throw new ClipError('"reviewNotes" must be a string');

  const reviewField = (name: 'reviewedBy' | 'reviewedOn'): string | null => {
    const value = json[name];
    if (value !== null && !isNonEmptyString(value)) {
      throw new ClipError(`"${name}" must be null or a non-empty string`);
    }
    if (reviewed && value === null) {
      throw new ClipError(`a reviewed clip must record "${name}"`);
    }
    return value;
  };

  return {
    gloss,
    fps: FPS,
    frames,
    ...(face && { face }),
    in: first,
    out: last,
    source,
    sourceId,
    reviewed,
    reviewedBy: reviewField('reviewedBy'),
    reviewedOn: reviewField('reviewedOn'),
    reviewNotes,
  };
}
