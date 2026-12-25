import { describe, expect, it } from 'vitest';
import { describeGloss } from './describeGloss';
import { GlossError, validateGloss } from './validateGloss';

const DICTIONARY = ['COFFEE', 'WANT', 'YOU'];
const one = (signs: unknown[], face: unknown[] = []) => ({ sentences: [{ signs, face }] });

describe('validateGloss', () => {
  it('keeps dictionary signs, fingerspelled words and face tags', () => {
    const signs = [{ gloss: 'YOU', en: 'you' }, { gloss: 'WANT' }, { fs: 'JOHN' }];
    const face = [{ type: 'yes-no-question', from: 0, to: 2 }];
    expect(validateGloss(one(signs, face), DICTIONARY)).toEqual([{ signs, face }]);
  });

  it('fingerspells a sign that is not in the dictionary, in the same place', () => {
    const signs = [{ gloss: 'YOU' }, { gloss: 'TEA', en: 'tea' }, { gloss: 'WANT' }];
    const face = [{ type: 'topic', from: 1, to: 1 }];
    const [sentence] = validateGloss(one(signs, face), DICTIONARY);
    expect(sentence).toEqual({ signs: [{ gloss: 'YOU' }, { fs: 'TEA' }, { gloss: 'WANT' }], face });
  });

  it.each([
    ['no English word', { gloss: 'TEA' }],
    ['a pointing sign', { gloss: 'IX-1', en: 'I' }],
    ['a bare pointing sign', { gloss: 'IX', en: 'it' }],
    ['a classifier', { gloss: 'CL:3', en: 'car' }],
    ['a number', { gloss: '5', en: 'five' }],
    ['two words', { gloss: 'ICE-CREAM', en: 'ice cream' }],
  ])('refuses a missing sign with %s', (_, entry) => {
    expect(() => validateGloss(one([entry]), DICTIONARY)).toThrow(/not in the sign dictionary and can't be fingerspelled/);
  });

  it.each(['JOSÉ', "O'BRIEN", 'JOHN SMITH', '42', ''])('refuses to fingerspell %j', (fs) => {
    expect(() => validateGloss(one([{ fs }]), DICTIONARY)).toThrow(/can't be fingerspelled/);
  });

  it('lists every problem at once', () => {
    const json = { sentences: [{ signs: [{ gloss: 'IX-1' }], face: [] }, { signs: [{ gloss: '5' }], face: [] }] };
    expect(() => validateGloss(json, DICTIONARY)).toThrow(/IX-1[^]*5/);
  });

  it.each([
    [{ type: 'topic', from: 0, to: 1 }, /covers signs 0 to 1/],
    [{ type: 'topic', from: -1, to: 0 }, /covers signs/],
    [{ type: 'topic', from: 1, to: 0 }, /covers signs/],
    [{ type: 'topic', from: 0.5, to: 0 }, /whole numbers/],
    [{ type: 'smile', from: 0, to: 0 }, /not a face tag/],
  ])('refuses the face range %j', (range, message) => {
    expect(() => validateGloss(one([{ gloss: 'YOU' }], [range]), DICTIONARY)).toThrow(message);
  });

  it.each([null, [], {}, { sentences: [] }, { sentences: [{}] }, one([]), one([null]), one([{ gloss: 'YOU', fs: 'A' }])])(
    'refuses %j',
    (json) => {
      expect(() => validateGloss(json, DICTIONARY)).toThrow(GlossError);
    },
  );
});

describe('describeGloss', () => {
  it('shows signs, spelled words and what each face tag covers', () => {
    const face = [{ type: 'topic' as const, from: 0, to: 0 }];
    expect(describeGloss([{ signs: [{ gloss: 'COFFEE' }, { fs: 'JOHN' }], face }, { signs: [{ gloss: 'YOU' }], face: [] }])).toBe(
      'COFFEE fs:JOHN [topic: COFFEE]\nYOU',
    );
  });
});
