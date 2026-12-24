import { Quaternion } from 'three';
import { describe, expect, it } from 'vitest';
import { REST_POSE, type Pose } from '../avatar/restPose';
import { parseClip, type Clip } from './clip';
import { DOUBLE_LETTER_STYLES, fingerspell, FingerspellError, lettersOf } from './fingerspell';

const ALPHABET = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

const clips = new Map<string, Clip>(
  Object.values(
    import.meta.glob<unknown>('../../public/clips/FS-*.json', { eager: true, import: 'default' }),
  ).map((json) => {
    const clip = parseClip(json);
    return [clip.gloss, clip];
  }),
);

/** Largest angle, in degrees, that any bone turns between two poses. */
function largestTurn(a: Pose, b: Pose): number {
  const q = (p: Pose, bone: string) =>
    new Quaternion().fromArray(p[bone as keyof Pose] ?? REST_POSE[bone as keyof Pose] ?? [0, 0, 0, 1]);
  const turns = Object.keys({ ...a, ...b }).map((bone) => q(a, bone).normalize().angleTo(q(b, bone).normalize()));
  return (Math.max(0, ...turns) * 180) / Math.PI;
}

const glosses = (word: string) => fingerspell(word, clips).segments.map((s) => s.gloss);

describe('letter clips', () => {
  it('cover the whole alphabet', () => {
    expect([...clips.keys()].sort()).toEqual(ALPHABET.map((l) => `FS-${l}`));
  });

  it('start and end at the rest pose', () => {
    for (const { gloss, frames } of clips.values()) {
      expect(largestTurn(frames[0]!, REST_POSE), gloss).toBeLessThan(0.1);
      expect(largestTurn(frames.at(-1)!, REST_POSE), gloss).toBeLessThan(0.1);
    }
  });

  it('move only for J and Z', () => {
    const moving = [...clips.values()].filter((c) =>
      c.frames.slice(c.in, c.out + 1).some((f) => largestTurn(f, c.frames[c.in]!) > 1),
    );
    expect(moving.map((c) => c.gloss).sort()).toEqual(['FS-J', 'FS-Z']);
  });

  it('are all different from each other', () => {
    const list = [...clips.values()];
    for (const [i, a] of list.entries()) {
      for (const b of list.slice(i + 1)) {
        expect(largestTurn(a.frames[a.out]!, b.frames[b.out]!), `${a.gloss} vs ${b.gloss}`).toBeGreaterThan(5);
      }
    }
  });
});

describe('lettersOf', () => {
  it('ignores case and outer spaces', () => {
    expect(lettersOf(' John ')).toEqual(['J', 'O', 'H', 'N']);
  });

  it.each([
    ['', /Type a word/],
    ['B2B', /not "2"/],
    ['O\'Brien', /not "'"/],
    ['José', /not "É"/],
    ['two words', /not a space/],
  ])('refuses %j instead of skipping characters', (word, message) => {
    expect(() => lettersOf(word)).toThrow(FingerspellError);
    expect(() => lettersOf(word)).toThrow(message);
  });
});

describe('fingerspell', () => {
  it('makes one segment per letter, in order and without overlaps', () => {
    const { segments, frames } = fingerspell('hello', clips);
    expect(segments.map((s) => s.gloss)).toEqual(['FS-H', 'FS-E', 'FS-L', 'FS-L', 'FS-O']);
    segments.forEach((s, i) => {
      expect(s.start).toBeGreaterThan(segments[i - 1]?.end ?? 0);
      expect(s.end).toBeGreaterThanOrEqual(s.start);
    });
    expect(segments.at(-1)!.end).toBeLessThan(frames.length);
  });

  it('starts and ends at rest', () => {
    const { frames } = fingerspell('JOHN', clips);
    expect(largestTurn(frames[0]!, REST_POSE)).toBeCloseTo(0);
    expect(largestTurn(frames.at(-1)!, REST_POSE)).toBeCloseTo(0);
  });

  it('shows each letter as its clip has it', () => {
    const { frames, segments } = fingerspell('CAT', clips);
    for (const s of segments) {
      const clip = clips.get(s.gloss)!;
      expect(largestTurn(frames[s.start]!, clip.frames[clip.in]!)).toBeLessThan(0.1);
    }
  });

  it.each([1, 2, 3, 5])('spells still letters at %d per second', (lettersPerSecond) => {
    const { segments } = fingerspell('CAT', clips, { lettersPerSecond });
    expect(segments[2]!.start - segments[1]!.start).toBe(30 / lettersPerSecond);
  });

  it('plays the whole movement of J, faster when spelling faster', () => {
    const clip = clips.get('FS-J')!;
    const length = (speed: number) => {
      const { segments, frames } = fingerspell('J', clips, { lettersPerSecond: speed });
      const { start, end } = segments[0]!;
      expect(largestTurn(frames[end]!, clip.frames[clip.out]!)).toBeLessThan(0.1);
      return end - start;
    };
    expect(length(2)).toBe(clip.out - clip.in);
    expect(length(4)).toBeLessThan(length(2));
  });

  it.each(DOUBLE_LETTER_STYLES)('shows a doubled letter with a visible %s', (doubles) => {
    const { frames, segments } = fingerspell('LL', clips, { doubles });
    const [a, b] = segments;
    const held = frames[a!.end]!;
    const between = frames.slice(a!.end + 1, b!.start);
    expect(Math.max(...between.map((f) => largestTurn(f, held)))).toBeGreaterThan(4);
    const after = largestTurn(frames[b!.start]!, held);
    if (doubles === 'slide') expect(after).toBeGreaterThan(4);
    else expect(after).toBeLessThan(0.1);
  });

  it('moves twice for a doubled Z', () => {
    expect(glosses('PIZZA')).toEqual(['FS-P', 'FS-I', 'FS-Z', 'FS-Z', 'FS-A']);
  });

  it('carries the review flag of each letter', () => {
    const mixed = new Map(clips).set('FS-A', { ...clips.get('FS-A')!, reviewed: true });
    mixed.set('FS-B', { ...clips.get('FS-B')!, reviewed: false });
    expect(fingerspell('AB', mixed).segments.map((s) => s.reviewed)).toEqual([true, false]);
  });

  it('never drops a letter that has no clip', () => {
    const missing = new Map(clips);
    missing.delete('FS-B');
    expect(() => fingerspell('ABC', missing)).toThrow(/no clip for the letter B/);
  });

  it.each([0, -1, NaN, 100])('refuses a speed of %d', (lettersPerSecond) => {
    expect(() => fingerspell('A', clips, { lettersPerSecond })).toThrow(/Speed must be/);
  });
});
