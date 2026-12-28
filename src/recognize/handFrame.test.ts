import { describe, expect, it } from 'vitest';
import { POINTS_PER_HAND, toHandFrame } from './handFrame';

const landmarks = Array.from({ length: POINTS_PER_HAND }, (_, i) => ({ x: i / 100, y: 0.5, z: -0.1 }));
const right = [{ categoryName: 'Right', score: 0.98 }];
const left = [{ categoryName: 'Left', score: 0.9 }];

describe('toHandFrame', () => {
  it('has no hands when none are seen', () => {
    expect(toHandFrame({ landmarks: [], handedness: [] }, 5, 640, 480)).toEqual({
      time: 5,
      width: 640,
      height: 480,
      hands: [],
    });
  });

  it('keeps each hand with its own side, score and points', () => {
    const { hands } = toHandFrame({ landmarks: [landmarks, landmarks], handedness: [right, left] }, 0, 640, 480);
    expect(hands.map((h) => [h.side, h.score])).toEqual([
      ['right', 0.98],
      ['left', 0.9],
    ]);
    expect(hands[0]!.points).toHaveLength(POINTS_PER_HAND);
    expect(hands[0]!.points[3]).toEqual([0.03, 0.5, -0.1]);
  });

  it('refuses a hand with missing points', () => {
    expect(() => toHandFrame({ landmarks: [landmarks.slice(1)], handedness: [right] }, 0, 640, 480)).toThrow(
      /20 points/,
    );
  });

  it.each([[[]], [[[{ categoryName: 'Unknown', score: 1 }]]]])('refuses a hand without a known side', (handedness) => {
    expect(() => toHandFrame({ landmarks: [landmarks], handedness }, 0, 640, 480)).toThrow(/unknown hand side/);
  });
});
