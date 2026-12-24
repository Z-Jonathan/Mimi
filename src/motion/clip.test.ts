import { describe, expect, it } from 'vitest';
import { ClipError, parseClip } from './clip';

const valid = {
  gloss: 'TEST',
  fps: 30,
  frames: [{ rightHand: [0, 0, 0, 1] }, {}],
  in: 0,
  out: 1,
  source: 'hand-made',
  sourceId: 'test',
  reviewed: false,
  reviewedBy: null,
  reviewedOn: null,
  reviewNotes: '',
};

describe('parseClip', () => {
  it('accepts a valid clip', () => {
    expect(parseClip(valid)).toEqual(valid);
  });

  it('keeps per-frame face weights', () => {
    const face = [{ browInnerUp: 0 }, { browInnerUp: 0.5 }];
    expect(parseClip({ ...valid, face }).face).toEqual(face);
  });

  it('allows small rounding errors in quaternions', () => {
    expect(() => parseClip({ ...valid, frames: [{}, { head: [0, 0, 0.7071, 0.7071] }] })).not.toThrow();
  });

  it('accepts a reviewed clip that records who and when', () => {
    const clip = { ...valid, reviewed: true, reviewedBy: 'A Signer', reviewedOn: '2026-12-23' };
    expect(parseClip(clip).reviewed).toBe(true);
  });

  it.each([
    ['a non-object', [], /JSON object/],
    ['an empty gloss', { ...valid, gloss: '' }, /"gloss"/],
    ['another frame rate', { ...valid, fps: 60 }, /"fps" must be 30, got 60/],
    ['no frames', { ...valid, frames: [] }, /"frames"/],
    ['an unknown bone', { ...valid, frames: [{}, { tail: [0, 0, 0, 1] }] }, /frames\[1\].*"tail"/],
    ['a VRM 0.x thumb name', { ...valid, frames: [{}, { rightThumbIntermediate: [0, 0, 0, 1] }] }, /rightThumbIntermediate/],
    ['a short quaternion', { ...valid, frames: [{}, { head: [0, 0, 1] }] }, /frames\[1\]\.head must be four/],
    ['a NaN component', { ...valid, frames: [{}, { head: [NaN, 0, 0, 1] }] }, /must be four numbers/],
    ['a non-unit quaternion', { ...valid, frames: [{}, { head: [0, 0, 1, 1] }] }, /unit quaternion/],
    ['a zero quaternion', { ...valid, frames: [{}, { head: [0, 0, 0, 0] }] }, /unit quaternion/],
    ['too few face entries', { ...valid, face: [{}] }, /one entry per frame/],
    ['a face weight above 1', { ...valid, face: [{}, { jawOpen: 2 }] }, /face\[1\]\.jawOpen/],
    ['out past the end', { ...valid, out: 2 }, /"in" and "out"/],
    ['in after out', { ...valid, in: 1, out: 0 }, /"in" and "out"/],
    ['a fractional in', { ...valid, in: 0.5 }, /"in" and "out"/],
    ['a missing reviewed flag', { ...valid, reviewed: undefined }, /"reviewed"/],
    ['a review without a reviewer', { ...valid, reviewed: true }, /must record "reviewedBy"/],
  ])('rejects %s', (_label, input, message) => {
    expect(() => parseClip(input)).toThrow(ClipError);
    expect(() => parseClip(input)).toThrow(message);
  });
});

describe('committed clips', () => {
  const files = Object.entries(
    import.meta.glob<unknown>('../../public/clips/*.json', { eager: true, import: 'default' }),
  );

  it('exist', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files)('%s is valid and named after its gloss', (path, json) => {
    expect(parseClip(json).gloss).toBe(path.split('/').pop()!.replace(/\.json$/, ''));
  });
});
