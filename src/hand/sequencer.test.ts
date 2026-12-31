import { describe, expect, it } from 'vitest';
import type { HandFrame, Point } from '../recognize/handFrame';
import { readLetter } from '../recognize/letterClassifier';
import { MovingLetterReader } from '../recognize/movingLetters';
import { CAMERA_DISTANCE, FIELD_OF_VIEW, HAND_CENTER } from './handView';
import { ALPHABET, LETTERS } from './letters';
import { toPoints, toRotations } from './rig';
import { handAt, planSpelling } from './sequencer';

const timing = { hold: 600, change: 250, gap: 350, last: 500 };

describe('planSpelling', () => {
  const ball = planSpelling([...'BALL'], { timing });

  it('holds each letter in turn, then relaxes', () => {
    const shown = [0, 1, 2, 3].map((i) => handAt(ball, i * 850 + 400).index);
    expect(shown).toEqual([0, 1, 2, 3]);
    expect(handAt(ball, ball.duration).index).toBeNull();
    expect(ball.duration).toBe(4 * 850 + 500 + 500);
  });

  it('makes the letter exactly while it is held', () => {
    const wanted = toPoints(toRotations(LETTERS.A!.pose));
    for (const time of [850 + 250, 850 + 849]) {
      toPoints(handAt(ball, time).rotations).forEach((p, i) => expect(p.distanceTo(wanted[i]!)).toBeCloseTo(0, 6));
    }
  });

  it('slides a repeated letter to the side', () => {
    const [first, second] = [2, 3].map((i) => handAt(ball, i * 850 + 400).rotations.position);
    expect(first!.x - second!.x).toBeGreaterThan(0.1);
  });

  it('slides back for a third one, so a long run stays in view', () => {
    const run = planSpelling([...'AAAA'], { timing });
    const [a, b, c, d] = [0, 1, 2, 3].map((i) => handAt(run, i * 850 + 400).rotations.position.x);
    expect([c, d]).toEqual([a, b]);
    expect(b).toBeLessThan(a!);
  });

  it('waits at a gap, and still slides a letter that repeats across it', () => {
    const spelling = planSpelling([...'AN NA'], { timing });
    const second = 2 * 850 + 350;
    expect(handAt(spelling, second - 1).index).toBe(1);
    expect(handAt(spelling, second + 1).index).toBe(3);
    expect(handAt(spelling, second + 400).rotations.position.x).toBeLessThan(handAt(spelling, 850 + 400).rotations.position.x);
  });

  it('steps from letter to letter without moving, if asked', () => {
    const spelling = planSpelling([...'JAZZ'], { timing, still: true });
    const seen = new Set<string>();
    for (let time = 0; time <= spelling.duration; time += 10) {
      seen.add(JSON.stringify(toPoints(handAt(spelling, time).rotations).map((p) => p.toArray())));
    }
    // J, A, Z, Z to the side, and the relaxed hand.
    expect(seen.size).toBe(5);
  });

  it('refuses a letter that has no pose instead of skipping it', () => {
    expect(() => planSpelling(['A', '?'], { timing })).toThrow('?');
  });
});

describe('J and Z', () => {
  /** What the camera's J and Z reader makes of the hand, at 30 images a second. */
  function readMoving(word: string): string {
    const spelling = planSpelling([...word], { timing });
    const reader = new MovingLetterReader();
    let read = '';
    for (let time = 0; time <= spelling.duration; time += 1000 / 30) {
      const points = toPoints(handAt(spelling, time).rotations).map(({ x, y, z }): Point => [0.5 + x / 6, 0.7 - y / 6, -z / 6]);
      const frame: HandFrame = { time, width: 1000, height: 1000, hands: [{ side: 'right', score: 1, points }] };
      read += reader.read(frame, readLetter(frame)).letter ?? '';
    }
    return read;
  }

  it('are drawn the right way round for the camera reader', () => {
    expect(readMoving('J')).toBe('J');
    expect(readMoving('Z')).toBe('Z');
  });

  it('are drawn twice when repeated', () => {
    expect(readMoving('ZZ')).toBe('ZZ');
    expect(readMoving('JJ')).toBe('JJ');
  });

  it('never jump', () => {
    for (const word of ['JAZZ', 'AJ', 'JJ']) {
      const spelling = planSpelling([...word], { timing });
      let before = toPoints(handAt(spelling, 0).rotations);
      for (let time = 5; time <= spelling.duration; time += 5) {
        const now = toPoints(handAt(spelling, time).rotations);
        now.forEach((p, i) => expect(p.distanceTo(before[i]!)).toBeLessThan(0.1));
        before = now;
      }
    }
  });
});

it('keeps every letter inside a square picture', () => {
  const JOINT = 0.1;
  const slope = Math.tan((FIELD_OF_VIEW * Math.PI) / 360);
  const outside = new Set<string>();
  for (const letter of ALPHABET) {
    const spelling = planSpelling([letter, letter], { timing });
    for (let time = timing.change; time < spelling.duration - 2 * timing.change; time += 25) {
      toPoints(handAt(spelling, time).rotations).forEach((point, i) => {
        const { x, y, z } = point.sub(HAND_CENTER);
        const edge = slope * (CAMERA_DISTANCE - z) - JOINT;
        if (Math.abs(x) > edge || Math.abs(y) > edge) outside.add(`${letter} point ${i}`);
      });
    }
  }
  expect([...outside]).toEqual([]);
});
