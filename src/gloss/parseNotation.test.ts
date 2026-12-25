import { describe, expect, it } from 'vitest';
import { NotationError, parseNotation } from './parseNotation';

describe('parseNotation', () => {
  it('reads signs and fingerspelled words', () => {
    expect(parseNotation('  HELLO MY  NAME fs:JOHN ')).toEqual([
      { signs: [{ gloss: 'HELLO' }, { gloss: 'MY' }, { gloss: 'NAME' }, { fs: 'JOHN' }], face: [] },
    ]);
  });

  it('starts a new sentence after a period', () => {
    const signs = parseNotation('HELLO. MY NAME fs:JOHN.').map((s) => s.signs.length);
    expect(signs).toEqual([1, 3]);
  });

  it('accepts joined glosses', () => {
    expect(parseNotation('THANK-YOU IX-1')[0]!.signs).toEqual([{ gloss: 'THANK-YOU' }, { gloss: 'IX-1' }]);
  });

  it('reads face tags around the signs they cover', () => {
    expect(parseNotation('topic(COFFEE) yes-no-question( YOU negation(WANT) ).')).toEqual([
      {
        signs: [{ gloss: 'COFFEE' }, { gloss: 'YOU' }, { gloss: 'WANT' }],
        face: [
          { type: 'topic', from: 0, to: 0 },
          { type: 'yes-no-question', from: 1, to: 2 },
          { type: 'negation', from: 2, to: 2 },
        ],
      },
    ]);
  });

  it.each([
    ['', /Type some signs/],
    [' . ', /Type some signs/],
    ['hello MY', /"hello" is not a gloss/],
    ['YOU WANT COFFEE?', /"COFFEE\?" is not a gloss/],
    ['NAME fs: JOHN', /needs a word/],
    ['question(YOU)', /"question\(" is not a face tag/],
    ['(YOU)', /not a face tag/],
    ['topic()', /needs signs inside/],
    ['topic(YOU. MY)', /missing its "\)"/],
    ['YOU)', /no face tag before it/],
  ])('refuses %j', (text, message) => {
    expect(() => parseNotation(text)).toThrow(NotationError);
    expect(() => parseNotation(text)).toThrow(message);
  });
});
