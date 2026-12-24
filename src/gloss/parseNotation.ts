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

/**
 * Reads the demo notation, one Gloss per sentence: `HELLO MY NAME fs:JOHN`.
 * A period at the end of a word ends the sentence.
 *
 * This is gloss, not English. Lowercase words are refused, so that an English
 * sentence is never signed word for word.
 */
export function parseNotation(text: string): Gloss[] {
  const sentences = text
    .split(/\.(?=\s|$)/)
    .map((sentence) => sentence.split(/\s+/).filter(Boolean))
    .filter((tokens) => tokens.length > 0);
  if (sentences.length === 0) throw new NotationError('Type some signs, like HELLO MY NAME fs:JOHN.');
  return sentences.map((tokens) => ({ signs: tokens.map(parseEntry), face: [] }));
}
