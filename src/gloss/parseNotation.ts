import { FACE_TAGS, isFaceTag } from './faceTags';
import type { Gloss, SignEntry } from './gloss';

export class NotationError extends Error {
  override name = 'NotationError';
}

const FINGERSPELL_PREFIX = 'fs:';
/** Capitals and digits, optionally joined: COFFEE, IX-1, THANK-YOU. */
const GLOSS = /^[A-Z0-9]+(?:[-:+][A-Z0-9]+)*$/;

function parseEntry(token: string): SignEntry {
  if (token.startsWith(FINGERSPELL_PREFIX)) {
    const word = token.slice(FINGERSPELL_PREFIX.length);
    if (word === '') throw new NotationError('"fs:" needs a word right after it, like fs:JOHN.');
    return { fs: word };
  }
  if (!GLOSS.test(token)) {
    throw new NotationError(
      `"${token}" is not a gloss. Write signs in capitals (HELLO) and fingerspelled words as fs:JOHN.`,
    );
  }
  return { gloss: token };
}

/** A tag with its opening bracket, a closing bracket, or a sign. */
const TOKEN = /[^\s()]*\(|\)|[^\s()]+/g;

function parseSentence(tokens: readonly string[]): Gloss {
  const signs: SignEntry[] = [];
  const face: Gloss['face'] = [];
  const open: Gloss['face'] = [];
  for (const token of tokens) {
    if (token.endsWith('(')) {
      const type = token.slice(0, -1);
      if (!isFaceTag(type)) {
        throw new NotationError(`"${token}" is not a face tag. The face tags are: ${FACE_TAGS.join(', ')}.`);
      }
      const range = { type, from: signs.length, to: -1 };
      open.push(range);
      face.push(range);
    } else if (token === ')') {
      const range = open.pop();
      if (!range) throw new NotationError('There is a ")" with no face tag before it.');
      range.to = signs.length - 1;
      if (range.to < range.from) throw new NotationError(`${range.type}() needs signs inside its brackets.`);
    } else {
      signs.push(parseEntry(token));
    }
  }
  const unclosed = open.pop();
  if (unclosed) throw new NotationError(`${unclosed.type}( is missing its ")" before the sentence ends.`);
  return { signs, face };
}

/**
 * Reads the demo notation, one Gloss per sentence: `HELLO MY NAME fs:JOHN`.
 * A period at the end of a word ends the sentence. A face tag wraps the signs it
 * covers, and tags can nest: `topic(COFFEE) yes-no-question(YOU WANT)`.
 *
 * This is gloss, not English. Lowercase words are refused, so that an English
 * sentence is never signed word for word.
 */
export function parseNotation(text: string): Gloss[] {
  const sentences = text
    .split(/\.(?=\s|$)/)
    .map((sentence) => sentence.match(TOKEN) ?? [])
    .filter((tokens) => tokens.length > 0);
  if (sentences.length === 0) throw new NotationError('Type some signs, like HELLO MY NAME fs:JOHN.');
  return sentences.map(parseSentence);
}
