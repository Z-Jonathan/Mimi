import { describe, expect, it } from 'vitest';
import type { Hand, HandFrame, Point } from './handFrame';
import { LABELS, MIN_CONFIDENCE, pickLetter, prepareLandmarks, readLetter, scoreLetters } from './letterClassifier';
// Written by tools/export_letter_model.py, from the original code and model.
import samples from './letterSamples.json';

describe('prepareLandmarks', () => {
  it.each(samples.hands)('matches the original code on a $width × $height image', (hand) => {
    const prepared = prepareLandmarks(hand.points as [number, number][], hand.width, hand.height)!;
    expect(prepared).toHaveLength(hand.prepared.length);
    prepared.forEach((v, i) => expect(v).toBeCloseTo(hand.prepared[i]!, 12));
  });

  it('has no answer when all the points are in one place', () => {
    expect(prepareLandmarks(Array.from({ length: 21 }, () => [0.5, 0.5] as const), 640, 480)).toBeNull();
  });
});

describe('scoreLetters', () => {
  it('has samples of all 26 letters', () => {
    expect(new Set(samples.rows.map((r) => r.label))).toEqual(new Set(LABELS));
  });

  // The original app runs an 8-bit version of the model, which moves its scores a little.
  it.each(samples.rows.map((row, i) => ({ ...row, i })))('matches the original model on sample $i ($label)', (row) => {
    const scores = scoreLetters(row.input);
    expect(scores).toHaveLength(row.output.length);
    scores.forEach((v, i) => expect(Math.abs(v - row.output[i]!)).toBeLessThan(0.06));
  });
});

const scoresFor = (letter: string, score: number): number[] =>
  LABELS.map((l) => (l === letter ? score : (1 - score) / (LABELS.length - 1)));

describe('pickLetter', () => {
  it('takes a clear letter', () => {
    expect(pickLetter(scoresFor('A', 0.95))).toEqual({ letter: 'A', confidence: 0.95 });
  });

  it('has no letter when the best one is not sure enough', () => {
    const confidence = MIN_CONFIDENCE - 0.01;
    expect(pickLetter(scoresFor('A', confidence))).toEqual({ letter: null, confidence });
  });

  it.each(['J', 'Z'])('never takes %s, which moves, from one image', (letter) => {
    expect(pickLetter(scoresFor(letter, 1)).letter).toBeNull();
  });
});

describe('readLetter', () => {
  // A sample that is read clearly, put back into a square image around its wrist.
  const sample = samples.rows.find((r) => r.label === 'B' && r.output[LABELS.indexOf('B')]! > 0.97)!;
  const right = Array.from(
    { length: 21 },
    (_, i): Point => [0.5 + 0.4 * sample.input[2 * i]!, 0.5 + 0.4 * sample.input[2 * i + 1]!, 0],
  );
  const left = right.map(([x, y, z]): Point => [1 - x, y, z]);
  const hand = (side: Hand['side'], points: Point[]): Hand => ({ side, score: 1, points });
  const frame = (...hands: Hand[]): HandFrame => ({ time: 7, width: 1000, height: 1000, hands });

  it('reads the same letter from either hand', () => {
    const fromRight = readLetter(frame(hand('right', right)));
    const fromLeft = readLetter(frame(hand('left', left)));
    expect(fromRight).toMatchObject({ time: 7, letter: 'B' });
    expect(fromLeft).toMatchObject({ time: 7, letter: 'B' });
    expect(fromLeft.confidence).toBeCloseTo(fromRight.confidence, 2);
  });

  it('reads nothing without a hand, or when two hands could be spelling', () => {
    const nothing = { time: 7, letter: null, confidence: 0 };
    expect(readLetter(frame())).toEqual(nothing);
    expect(readLetter(frame(hand('right', right), hand('left', left)))).toEqual(nothing);
  });
});
