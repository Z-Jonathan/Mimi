export type Result = 'pass' | 'fail';

/** One signer's work on one item, kept in the browser until it is exported. */
export interface Draft {
  /** Null while there are only notes. */
  result: Result | null;
  notes: string;
  /** Of the motion that was reviewed. */
  fingerprint: string;
  /** YYYY-MM-DD, or null while there is no result. */
  reviewedOn: string | null;
}

/** Drafts by what was reviewed: clips by gloss, sentences by their notation. */
export interface Drafts {
  clips: Record<string, Draft>;
  sentences: Record<string, Draft>;
}

interface Review {
  result: Result;
  notes: string;
  fingerprint: string;
  reviewedOn: string;
}

/** The file a signer sends back (PLAN.md, Review file). Read by tools/apply_reviews.py. */
export interface ReviewFile {
  format: 'mimi-review';
  version: 1;
  reviewer: string;
  fluentSigner: true;
  clips: ({ gloss: string } & Review)[];
  sentences: ({ notation: string } & Review)[];
}

export class ReviewError extends Error {
  override name = 'ReviewError';
}

export const emptyDrafts = (): Drafts => ({ clips: {}, sentences: {} });

/** Today in the signer's own time zone. */
export function today(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/**
 * `draft` as it applies to the motion as it is now. If the motion has changed
 * since the review, the notes stay but the result has to be given again.
 */
export function refreshDraft(draft: Draft, fingerprint: string): Draft {
  if (draft.fingerprint === fingerprint) return draft;
  return { ...draft, result: null, reviewedOn: null, fingerprint };
}

function finished(drafts: Record<string, Draft>): [string, Review][] {
  return Object.entries(drafts).flatMap(([name, { result, notes, fingerprint, reviewedOn }]) => {
    if (result === null || reviewedOn === null) return [];
    if (result === 'fail' && notes.trim() === '') {
      throw new ReviewError(`${name} is marked Fail but has no notes. Say what is wrong with it.`);
    }
    return [[name, { result, notes: notes.trim(), fingerprint, reviewedOn }]];
  });
}

/** Names of items that have notes but no result. These are not exported. */
export function undecided({ clips, sentences }: Drafts): string[] {
  return Object.entries({ ...clips, ...sentences })
    .filter(([, d]) => d.result === null && d.notes.trim() !== '')
    .map(([name]) => name);
}

export function buildReviewFile(reviewer: string, fluentSigner: boolean, drafts: Drafts): ReviewFile {
  if (reviewer.trim() === '') throw new ReviewError('Fill in your name first.');
  if (!fluentSigner) throw new ReviewError('Only a fluent ASL signer can review signs.');
  const clips = finished(drafts.clips).map(([gloss, review]) => ({ gloss, ...review }));
  const sentences = finished(drafts.sentences).map(([notation, review]) => ({ notation, ...review }));
  if (clips.length + sentences.length === 0) throw new ReviewError('Nothing is marked Pass or Fail yet.');
  return { format: 'mimi-review', version: 1, reviewer: reviewer.trim(), fluentSigner, clips, sentences };
}
