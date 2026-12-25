import { Euler, Quaternion } from 'three';
import { describe, expect, it } from 'vitest';
import { FACE_TAGS, type FaceTag } from '../gloss/faceTags';
import { activeTags, addHeadMovement, faceWeights, type FaceMotion } from './faceGrammar';
import { parseFaceMapping } from './faceMapping';
import type { Pose, Quat } from './restPose';

const tagged = (...faceTags: FaceMotion['faceTags']): FaceMotion => ({ fps: 30, clipFace: [], faceTags });
const during = (type: FaceTag, start = 20, end = 80) => tagged({ type, start, end });

const mapping = parseFaceMapping({
  avatar: 'Test',
  tags: {
    'yes-no-question': [{ morph: 'Up', weight: 1 }],
    topic: [{ morph: 'Up', weight: 1 }],
    'wh-question': [{ expression: 'furrow', weight: 0.8 }],
  },
  arkit: { browInnerUp: [{ morph: 'Up', weight: 0.6 }], jawOpen: [{ morph: 'Open', weight: 1 }] },
});

/** Neck and head together, in degrees. Pitch is positive forward. */
function headAngles(pose: Pose): { pitch: number; yaw: number } {
  const q = (bone: 'neck' | 'head') => new Quaternion().fromArray(pose[bone] ?? [0, 0, 0, 1]);
  const { x, y } = new Euler().setFromQuaternion(q('neck').multiply(q('head')), 'YXZ');
  return { pitch: (x * 180) / Math.PI, yaw: (y * 180) / Math.PI };
}

const headDuring = (type: FaceTag) =>
  Array.from({ length: 61 }, (_, i) => headAngles(addHeadMovement({}, activeTags(during(type), 20 + i))));

describe('activeTags', () => {
  it('is at full strength on the signs and ramps outside them', () => {
    const strength = (position: number) => activeTags(during('topic'), position)[0]?.strength ?? 0;
    expect([20, 50, 80].map(strength)).toEqual([1, 1, 1]);
    expect([15, 85, 0].map(strength)).toEqual([0, 0, 0]);
    expect(strength(17.5)).toBeCloseTo(0.5);
    expect(strength(82.5)).toBeCloseTo(0.5);
  });
});

describe('addHeadMovement', () => {
  it('leaves the pose alone when no tag moves the head', () => {
    const pose: Pose = { head: [0, 0, 0, 1] };
    expect(addHeadMovement(pose, [])).toBe(pose);
    expect(addHeadMovement(pose, activeTags(during('conditional'), 50))).toBe(pose);
  });

  it('tilts forward for questions, more for wh-questions, and back for topics', () => {
    const pitch = (type: FaceTag) => headDuring(type)[30]!.pitch;
    expect(pitch('yes-no-question')).toBeGreaterThan(3);
    expect(pitch('wh-question')).toBeGreaterThan(pitch('yes-no-question'));
    expect(pitch('topic')).toBeLessThan(-3);
  });

  it('shakes both ways for negation, without nodding', () => {
    const angles = headDuring('negation');
    expect(Math.max(...angles.map((a) => a.yaw))).toBeGreaterThan(8);
    expect(Math.min(...angles.map((a) => a.yaw))).toBeLessThan(-8);
    for (const { pitch } of angles) expect(pitch).toBeCloseTo(0);
  });

  it('nods forward and back up for affirmation, without shaking', () => {
    const angles = headDuring('affirmation');
    expect(Math.max(...angles.map((a) => a.pitch))).toBeGreaterThan(8);
    expect(Math.min(...angles.map((a) => a.pitch))).toBeCloseTo(0, 0);
    for (const { yaw } of angles) expect(yaw).toBeCloseTo(0);
  });

  it('adds to the head rotation of the sign and keeps the other bones', () => {
    const head = new Quaternion().setFromEuler(new Euler(0.2, 0, 0)).toArray() as Quat;
    const pose: Pose = { head, rightHand: [0, 0, 1, 0] };
    const moved = addHeadMovement(pose, activeTags(during('yes-no-question'), 50));
    expect(headAngles(moved).pitch).toBeCloseTo(headAngles(pose).pitch + 6);
    expect(moved.rightHand).toEqual(pose.rightHand);
  });

  it('moves smoothly through a whole tag', () => {
    for (const type of FACE_TAGS) {
      let last = { pitch: 0, yaw: 0 };
      for (let position = 10; position <= 90; position++) {
        const now = headAngles(addHeadMovement({}, activeTags(during(type), position)));
        expect(Math.hypot(now.pitch - last.pitch, now.yaw - last.yaw), type).toBeLessThan(6);
        last = now;
      }
      expect(Math.hypot(last.pitch, last.yaw), type).toBe(0);
    }
  });
});

describe('faceWeights', () => {
  it('is neutral, with every target named, when nothing plays', () => {
    const { morphs, expressions } = faceWeights(mapping, null, 0);
    expect([...morphs]).toEqual([['Up', 0], ['Open', 0]]);
    expect([...expressions]).toEqual([['furrow', 0]]);
  });

  it('scales tag targets by the ramp', () => {
    expect(faceWeights(mapping, during('yes-no-question'), 50).morphs.get('Up')).toBe(1);
    expect(faceWeights(mapping, during('yes-no-question'), 17.5).morphs.get('Up')).toBeCloseTo(0.5);
    expect(faceWeights(mapping, during('wh-question'), 50).expressions.get('furrow')).toBeCloseTo(0.8);
  });

  it('holds the brows between two raised tags one join apart', () => {
    const motion = tagged({ type: 'topic', start: 0, end: 20 }, { type: 'yes-no-question', start: 25, end: 40 });
    for (let position = 20; position <= 25; position += 0.5) {
      expect(faceWeights(mapping, motion, position).morphs.get('Up')).toBeCloseTo(1);
    }
  });

  it('applies clip faces, interpolated between frames', () => {
    const motion: FaceMotion = { fps: 30, clipFace: [{ jawOpen: 0.2 }, { jawOpen: 0.6 }], faceTags: [] };
    expect(faceWeights(mapping, motion, 0.5).morphs.get('Open')).toBeCloseTo(0.4);
  });

  it('adds clip faces and tags together, up to 1', () => {
    const motion: FaceMotion = { ...during('topic', 0, 0), clipFace: [{ browInnerUp: 1 }] };
    expect(faceWeights(mapping, motion, 0).morphs.get('Up')).toBe(1);
  });
});
