import { describe, expect, it } from 'vitest';
import { MAX_LETTERS, toSpelling } from './spelling';

const spell = (text: string): string | undefined => toSpelling(text).items?.join('');

describe('toSpelling', () => {
  it.each([
    ['hello', 'HELLO'],
    ['  Anna ', 'ANNA'],
    ['Zoë', 'ZOE'],
    ['Zoe\u0308', 'ZOE'], // the accent as a separate character
    ['José Núñez', 'JOSE NUNEZ'],
    ['Nguyễn', 'NGUYEN'],
    ['Søren', 'SOREN'],
    ['Łukasz', 'LUKASZ'],
    ['Strauß', 'STRAUSS'],
    ['Ægir', 'AEGIR'],
    ["O'Neil", 'ONEIL'],
    ['D’Arcy', 'DARCY'],
    ['Anne-Marie', 'ANNE MARIE'],
    ['Mary   -  Jane', 'MARY JANE'],
    ['-Ann-', 'ANN'],
  ])('spells %j as %j', (typed, spelled) => {
    expect(spell(typed)).toBe(spelled);
  });

  it.each(['', '   ', '-', "'", ' - ’ '])('asks for a name when there are no letters in %j', (typed) => {
    expect(toSpelling(typed).problem).toMatch('Type a name');
  });

  it('names what it can’t spell, once each, and spells none of it', () => {
    expect(toSpelling('R2D2!')).toEqual({ problem: expect.stringMatching(/2 !$/) });
    expect(toSpelling('Sam 👩‍🚀').problem).toMatch(/👩‍🚀$/);
    expect(toSpelling('Анна').problem).toMatch('А н а');
    expect(toSpelling('12345').problem).toMatch(/1 2 3 …$/);
  });

  it(`takes ${MAX_LETTERS} letters, not counting gaps and apostrophes`, () => {
    expect(spell("Christopher-O'Neil")).toHaveLength(17);
    expect(spell('ABCDEFGHIJKLMNOP')).toHaveLength(16);
    expect(toSpelling('ABCDEFGHIJKLMNOPQ').problem).toMatch('17 letters');
    // One typed character can be two letters.
    expect(toSpelling('ABCDEFGHIJKLMNOß').problem).toMatch('17 letters');
  });
});
