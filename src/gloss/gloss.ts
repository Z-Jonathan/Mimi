import type { FaceTag } from './faceTags';

/** A dictionary sign, or a word to fingerspell. `en` is the English word a sign came from. */
export type SignEntry = { gloss: string; en?: string } | { fs: string };

/** One sentence in ASL gloss (PLAN.md, Formats, 1 → 2). */
export interface Gloss {
  signs: SignEntry[];
  /** `from` and `to` are indices into `signs`, both inclusive. */
  face: { type: FaceTag; from: number; to: number }[];
}
