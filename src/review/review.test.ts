import { describe, expect, it } from 'vitest';
import { fingerprint, type Seen } from './fingerprint';
import { buildReviewFile, emptyDrafts, refreshDraft, today, undecided, type Draft } from './review';

const draft = (changes: Partial<Draft> = {}): Draft => ({
  result: 'pass', notes: '', fingerprint: 'abc', reviewedOn: '2026-12-26', ...changes,
});

describe('fingerprint', () => {
  const seen: Seen = {
    frames: [{ rightHand: [0, 0, 0, 1], head: [-0, 0.6, 0, 0.8] }, {}],
    face: [{ jawOpen: 0.1 }, {}],
    in: 0,
    out: 1,
  };

  it('matches tools/apply_reviews.py', async () => {
    // The same motion and hash are in tools/test_apply_reviews.py.
    expect(await fingerprint(seen)).toBe('0ba45dffb8376f1524b99daec80679881c0ce8f0be1c9a8d31a448fc88949f01');
  });

  it('ignores the order of the bones', async () => {
    const [first, ...rest] = seen.frames;
    const reordered = Object.fromEntries(Object.entries(first!).reverse());
    expect(await fingerprint({ ...seen, frames: [reordered, ...rest] })).toBe(await fingerprint(seen));
  });

  it.each<[string, Partial<Seen>]>([
    ['a rotation', { frames: [{ rightHand: [0, 0, 0, 1], head: [0, 0.8, 0, 0.6] }, {}] }],
    ['the bone that turns', { frames: [{ leftHand: [0, 0, 0, 1], head: [-0, 0.6, 0, 0.8] }, {}] }],
    ['the trim', { out: 0 }],
    ['the face', { face: [{ jawOpen: 0.2 }, {}] }],
  ])('changes with %s', async (_label, change) => {
    expect(await fingerprint({ ...seen, ...change })).not.toBe(await fingerprint(seen));
  });
});

describe('refreshDraft', () => {
  it('keeps a review of the same motion', () => {
    expect(refreshDraft(draft(), 'abc')).toEqual(draft());
  });

  it('drops the result but keeps the notes when the motion has changed', () => {
    expect(refreshDraft(draft({ notes: 'too low' }), 'new')).toEqual({
      result: null, notes: 'too low', fingerprint: 'new', reviewedOn: null,
    });
  });
});

describe('buildReviewFile', () => {
  it('exports clips and sentences with a result, and leaves out bare notes', () => {
    const drafts = {
      clips: { COFFEE: draft(), WATER: draft({ result: null, notes: 'hm', reviewedOn: null }) },
      sentences: { 'MY NAME fs:JO': draft({ result: 'fail', notes: ' stiff ' }) },
    };
    expect(buildReviewFile(' A Signer ', true, drafts)).toEqual({
      format: 'mimi-review',
      version: 1,
      reviewer: 'A Signer',
      fluentSigner: true,
      clips: [{ gloss: 'COFFEE', result: 'pass', notes: '', fingerprint: 'abc', reviewedOn: '2026-12-26' }],
      sentences: [
        { notation: 'MY NAME fs:JO', result: 'fail', notes: 'stiff', fingerprint: 'abc', reviewedOn: '2026-12-26' },
      ],
    });
    expect(undecided(drafts)).toEqual(['WATER']);
  });

  it('refuses a review that would not count', () => {
    const drafts = { clips: { COFFEE: draft() }, sentences: {} };
    expect(() => buildReviewFile(' ', true, drafts)).toThrow(/name/);
    expect(() => buildReviewFile('A', false, drafts)).toThrow(/fluent/);
    expect(() => buildReviewFile('A', true, emptyDrafts())).toThrow(/Nothing/);
    const failed = { clips: { COFFEE: draft({ result: 'fail', notes: ' ' }) }, sentences: {} };
    expect(() => buildReviewFile('A', true, failed)).toThrow(/COFFEE.*no notes/);
  });
});

it('dates a review in local time', () => {
  expect(today(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
});
