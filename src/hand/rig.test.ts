import { describe, expect, it } from 'vitest';
import { LABELS, prepareLandmarks, scoreLetters } from '../recognize/letterClassifier';
import { ALPHABET, LETTERS, RELAXED } from './letters';
import { blend, BONES, FINGERS, firstPoint, POINT_COUNT, toPoints, toRotations, type Rotations } from './rig';

const letters = Object.entries(LETTERS);
const pointsOf = (letter: string) => toPoints(toRotations(LETTERS[letter]!.pose));

function expectFixedBones(rotations: Rotations): void {
  const points = toPoints(rotations);
  expect(points).toHaveLength(POINT_COUNT);
  for (const finger of FINGERS) {
    const first = firstPoint(finger);
    expect(points[first]!.distanceTo(points[0]!)).toBeCloseTo(BONES[finger].base.length(), 6);
    BONES[finger].lengths.forEach((length, i) => {
      expect(points[first + i + 1]!.distanceTo(points[first + i]!)).toBeCloseTo(length, 6);
    });
  }
}

describe('the hand', () => {
  it('keeps its bone lengths on the way from one letter to the next', () => {
    for (const [, from] of letters) {
      for (const [, to] of letters) {
        for (const t of [0, 0.3, 0.5, 1]) expectFixedBones(blend(toRotations(from.pose), toRotations(to.pose), t));
      }
    }
    expectFixedBones(toRotations(RELAXED));
  });

  it('is a right hand: with the palm to the viewer, the thumb is on their right', () => {
    const points = pointsOf('L');
    expect(points[4]!.x).toBeGreaterThan(points[5]!.x);
    expect(points[5]!.x).toBeGreaterThan(points[17]!.x);
    // The curled fingers are on the viewer's side of the hand, so this is the palm and not the back.
    expect(points[10]!.z).toBeGreaterThan(points[9]!.z + 0.3);
  });
});

describe('letters', () => {
  it('are all named A-Z, and none claims to be reviewed', () => {
    for (const [name, letter] of letters) {
      expect(ALPHABET).toContain(name);
      expect(letter.reviewed).toBe(false);
    }
  });

  it('has all 26 letters', () => {
    expect(letters.map(([name]) => name)).toEqual(ALPHABET);
  });

  it('are all different shapes', () => {
    const shapes = letters.map(([, { pose, path }]) => JSON.stringify([pose, path]));
    expect(new Set(shapes).size).toBe(26);
  });

  // This catches badly wrong shapes only. The reader accepts mirrored hands too (the test above covers those),
  // and it can't show that a letter is right: only a signer can.
  // It disagrees about these. J and Z move, our P is read as H, and it rarely accepts the
  // others from real hands either (PLAN.md, Findings).
  const NOT_READ = ['J', 'N', 'P', 'Q', 'S', 'T', 'U', 'Z'];
  it.each(letters.map(([name]) => name).filter((name) => !NOT_READ.includes(name)))(
    '%s looks like itself to the camera letter reader',
    (name) => {
      const image = pointsOf(name).map(({ x, y }) => [0.5 + x / 6, 0.7 - y / 6] as const);
      const scores = scoreLetters(prepareLandmarks(image, 1000, 1000)!);
      const best = LABELS[scores.indexOf(Math.max(...scores))];
      expect(`${best} ${Math.max(...scores).toFixed(2)}`).toMatch(new RegExp(`^${name} `));
    },
  );
});
