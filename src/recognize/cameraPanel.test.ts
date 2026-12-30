import { describe, expect, it } from 'vitest';
import { describeLetter } from './cameraPanel';
import type { Hand, HandFrame } from './handFrame';

const hand: Hand = { side: 'right', score: 1, points: [] };
const frame = (...hands: Hand[]): HandFrame => ({ time: 0, width: 640, height: 480, hands });

describe('describeLetter', () => {
  it('shows a letter with its confidence, never rounded up', () => {
    expect(describeLetter(frame(hand), { time: 0, letter: 'A', confidence: 0.998 })).toBe('A 99%');
  });

  it('says when a letter has been added to the message', () => {
    expect(describeLetter(frame(hand), { time: 0, letter: 'A', confidence: 0.95 }, true)).toBe('A 95% · added');
  });

  it('says when a drawn letter has been added', () => {
    expect(describeLetter(frame(hand), { time: 0, letter: null, confidence: 0.6 }, false, 'J')).toBe('J · added');
  });

  it('says when a hand is unclear', () => {
    expect(describeLetter(frame(hand), { time: 0, letter: null, confidence: 0.6 })).toBe('Unclear');
  });

  it('tells no hand and two hands apart from an unclear one', () => {
    const nothing = { time: 0, letter: null, confidence: 0 };
    expect(describeLetter(frame(), nothing)).toBe('');
    expect(describeLetter(frame(hand, hand), nothing)).toMatch(/one hand/);
  });
});
