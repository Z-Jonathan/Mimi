import type { Gloss, SignEntry } from './gloss';

const name = (entry: SignEntry): string => ('fs' in entry ? `fs:${entry.fs}` : entry.gloss);

/** Gloss for people to read: `YOU WANT COFFEE [yes-no-question: YOU WANT COFFEE]`. */
export function describeGloss(sentences: readonly Gloss[]): string {
  return sentences
    .map(({ signs, face }) => {
      const names = signs.map(name);
      const tags = face.map(({ type, from, to }) => `[${type}: ${names.slice(from, to + 1).join(' ')}]`);
      return [...names, ...tags].join(' ');
    })
    .join('\n');
}
