/**
 * v1 facial grammar tags used in the gloss format (PLAN.md, Facial grammar).
 * Draft list: every tag's realization must be confirmed by a fluent signer.
 */
export const FACE_TAGS = [
  'yes-no-question',
  'wh-question',
  'negation',
  'affirmation',
  'topic',
  'conditional',
] as const;

export type FaceTag = (typeof FACE_TAGS)[number];

export function isFaceTag(value: string): value is FaceTag {
  return (FACE_TAGS as readonly string[]).includes(value);
}

/**
 * Tags whose brows come from the avatar's face file. Negation and affirmation
 * are head movement only, so they need no face-file entry.
 */
export const BROW_TAGS: readonly FaceTag[] = [
  'yes-no-question',
  'wh-question',
  'topic',
  'conditional',
];

/** Tags that move the head back and forth. They add on top of a brow tag. */
export const HEAD_MOVEMENT_TAGS: readonly FaceTag[] = ['negation', 'affirmation'];
