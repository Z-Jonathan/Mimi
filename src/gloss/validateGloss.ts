import { isFaceTag } from './faceTags';
import type { Gloss, SignEntry } from './gloss';

export class GlossError extends Error {
  override name = 'GlossError';
}

/** Letters that have a fingerspelling clip. */
const SPELLABLE = /^[A-Z]+$/;
/** Pointing signs, classifiers and numbers. Spelling their English word would not be ASL. */
const NEVER_SPELLED = /^(?:IX|CL)(?:[-:]|$)|\d/;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Checks one entry, and turns a sign missing from the dictionary into a fingerspelled word. */
function checkEntry(entry: unknown, dictionary: ReadonlySet<string>): SignEntry {
  if (!isObject(entry)) throw new GlossError(`${JSON.stringify(entry)} is not a sign.`);
  const { gloss, en, fs } = entry;

  if (typeof fs === 'string' && gloss === undefined) {
    const word = fs.trim().toUpperCase();
    if (!SPELLABLE.test(word)) throw new GlossError(`"${fs}" can't be fingerspelled: only the letters A-Z have clips.`);
    return { fs: word };
  }
  if (typeof gloss !== 'string' || gloss === '' || fs !== undefined || (en !== undefined && typeof en !== 'string')) {
    throw new GlossError(`${JSON.stringify(entry)} is not a sign.`);
  }
  if (dictionary.has(gloss)) return en === undefined ? { gloss } : { gloss, en };

  const word = en?.trim().toUpperCase() ?? '';
  if (NEVER_SPELLED.test(gloss) || !SPELLABLE.test(word)) {
    throw new GlossError(`${gloss}${en ? ` ("${en}")` : ''} is not in the sign dictionary and can't be fingerspelled.`);
  }
  return { fs: word };
}

function checkFace(range: unknown, signCount: number): Gloss['face'][number] {
  if (!isObject(range) || typeof range.type !== 'string' || !isFaceTag(range.type)) {
    throw new GlossError(`${JSON.stringify(range)} is not a face tag.`);
  }
  const { type, from, to } = range;
  if (!Number.isInteger(from) || !Number.isInteger(to)) {
    throw new GlossError(`${type} needs whole numbers for the signs it covers.`);
  }
  const [first, last] = [from as number, to as number];
  if (first < 0 || first > last || last >= signCount) {
    throw new GlossError(`${type} covers signs ${first} to ${last}, but the sentence has signs 0 to ${signCount - 1}.`);
  }
  return { type, from: first, to: last };
}

/**
 * Checks the model's output against the gloss format and the dictionary. Nothing
 * is dropped: every sign comes back as a sign or a fingerspelled word, in the same
 * place, or the whole reply is refused with every problem listed.
 */
export function validateGloss(json: unknown, dictionary: readonly string[]): Gloss[] {
  if (!isObject(json) || !Array.isArray(json.sentences) || json.sentences.length === 0) {
    throw new GlossError('The translation has no sentences.');
  }
  const known = new Set(dictionary);
  const problems = new Set<string>();
  const collect = <T>(items: readonly unknown[], check: (item: unknown) => T): T[] =>
    items.flatMap((item) => {
      try {
        return [check(item)];
      } catch (err) {
        if (!(err instanceof GlossError)) throw err;
        problems.add(err.message);
        return [];
      }
    });

  const sentences = collect(json.sentences, (sentence): Gloss => {
    if (!isObject(sentence) || !Array.isArray(sentence.signs) || !Array.isArray(sentence.face)) {
      throw new GlossError(`${JSON.stringify(sentence)} is not a sentence.`);
    }
    const count = sentence.signs.length;
    if (count === 0) throw new GlossError('A sentence in the translation has no signs.');
    return {
      signs: collect(sentence.signs, (entry) => checkEntry(entry, known)),
      face: collect(sentence.face, (range) => checkFace(range, count)),
    };
  });
  if (problems.size > 0) throw new GlossError(`Can't sign this yet:\n${[...problems].join('\n')}`);
  return sentences;
}
