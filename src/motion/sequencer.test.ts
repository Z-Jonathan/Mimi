import { Quaternion } from 'three';
import { describe, expect, it } from 'vitest';
import signList from '../../public/signs.json';
import { REST_POSE, type Pose, type Quat } from '../avatar/restPose';
import type { Gloss } from '../gloss/gloss';
import { parseNotation } from '../gloss/parseNotation';
import { parseClip, type Clip } from './clip';
import { FingerspellError } from './fingerspell';
import { sequence, SequenceError } from './sequencer';

const clips = new Map<string, Clip>(
  Object.values(import.meta.glob<unknown>('../../public/clips/*.json', { eager: true, import: 'default' })).map(
    (json) => {
      const clip = parseClip(json);
      return [clip.gloss, clip];
    },
  ),
);

const ARMS = ['leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand'];

/** Largest angle, in degrees, that any of `bones` (by default, all) turns between two poses. */
function largestTurn(a: Pose, b: Pose, bones = Object.keys({ ...a, ...b })): number {
  const q = (p: Pose, bone: string) =>
    new Quaternion()
      .fromArray(p[bone as keyof Pose] ?? REST_POSE[bone as keyof Pose] ?? [0, 0, 0, 1])
      .normalize();
  return (Math.max(0, ...bones.map((bone) => q(a, bone).angleTo(q(b, bone)))) * 180) / Math.PI;
}

const sign = (notation: string, from: ReadonlyMap<string, Clip> = clips) => sequence(parseNotation(notation), from);

const fake = (gloss: string, headX: number, face?: number): Clip => {
  const head: Quat = [Math.sin(headX), 0, 0, Math.cos(headX)];
  return {
    ...clips.get('HELLO')!,
    gloss,
    frames: [{}, { head }, { head }, {}],
    ...(face !== undefined && { face: [0, face, face, 0].map((browInnerUp) => ({ browInnerUp })) }),
    in: 1,
    out: 2,
  };
};

describe('sequence', () => {
  it('signs the first demo, in order and without overlaps', () => {
    const { segments, frames, clipFace } = sign('HELLO MY NAME fs:JOHN');
    expect(segments.map((s) => s.gloss)).toEqual(['HELLO', 'MY', 'NAME', 'FS-J', 'FS-O', 'FS-H', 'FS-N']);
    segments.forEach((s, i) => {
      expect(s.start).toBeGreaterThan(segments[i - 1]?.end ?? 0);
      expect(s.end).toBeGreaterThanOrEqual(s.start);
    });
    expect(segments.at(-1)!.end).toBeLessThan(frames.length);
    expect(clipFace).toHaveLength(frames.length);
  });

  it('plays exactly the trimmed part of each clip', () => {
    const { segments, frames } = sign('HELLO MY NAME');
    for (const { gloss, start, end } of segments) {
      const clip = clips.get(gloss)!;
      expect(frames.slice(start, end + 1)).toEqual(clip.frames.slice(clip.in, clip.out + 1));
    }
  });

  it('blends about 150 ms between signs that are close together', () => {
    const { segments } = sign('A B', new Map([['A', fake('A', 0)], ['B', fake('B', 0.1)]]));
    const seconds = (segments[1]!.start - segments[0]!.end) / 30;
    expect(seconds).toBeGreaterThan(0.12);
    expect(seconds).toBeLessThan(0.18);
  });

  it('never whips the arms between any two signs', () => {
    for (const a of [...signList, 'fs:J', 'fs:Z']) {
      for (const b of [...signList, 'fs:J', 'fs:Z']) {
        const { segments, frames } = sign(`${a} ${b}`);
        for (let i = segments[0]!.end; i < segments[1]!.start; i++) {
          expect(largestTurn(frames[i]!, frames[i + 1]!, ARMS), `${a} ${b}`).toBeLessThan(15.1);
        }
      }
    }
  });

  it('returns to rest between sentences, but not between signs', () => {
    const atRest = (notation: string) =>
      sign(notation).frames.flatMap((f, i) => (largestTurn(f, REST_POSE) < 0.01 ? [i] : []));
    const one = sign('HELLO MY');
    expect(atRest('HELLO MY')).toEqual([0, one.frames.length - 1]);

    const two = sign('HELLO. MY');
    const rests = atRest('HELLO. MY');
    expect(rests).toHaveLength(3);
    expect(rests[1]).toBeGreaterThan(two.segments[0]!.end);
    expect(rests[1]).toBeLessThan(two.segments[1]!.start);
  });

  it('carries face weights over from the clips and fades them in joins', () => {
    const { clipFace, segments } = sign('A B', new Map([['A', fake('A', 0, 0.8)], ['B', fake('B', 0)]]));
    const [a, b] = segments;
    expect(clipFace[a!.start]).toEqual({ browInnerUp: 0.8 });
    const fade = clipFace.slice(a!.end, b!.start).map((f) => f.browInnerUp!);
    expect(fade).toEqual([...fade].sort((x, y) => y - x));
    expect(fade.at(-1)).toBeLessThan(0.2);
    expect(clipFace[b!.start]).toEqual({});
  });

  it('carries the review flag of each sign', () => {
    const mixed = new Map(clips).set('MY', { ...clips.get('MY')!, reviewed: true });
    mixed.set('HELLO', { ...clips.get('HELLO')!, reviewed: false });
    expect(sign('HELLO MY', mixed).segments.map((s) => s.reviewed)).toEqual([false, true]);
  });

  it('never drops what it cannot sign', () => {
    expect(() => sign('HELLO ELEPHANT')).toThrow(/Not in the sign dictionary: ELEPHANT/);
    expect(() => sign('HELLO fs:R2D2')).toThrow(FingerspellError);
  });

  it('turns face ranges into frame ranges, in every sentence', () => {
    const { faceTags, segments } = sign('HELLO. topic(fs:JOHN) wh-question(YOU negation(WANT)) WHO');
    const of = (gloss: string) => segments.find((s) => s.gloss === gloss)!;
    expect(faceTags).toEqual([
      { type: 'topic', start: of('FS-J').start, end: of('FS-N').end },
      { type: 'wh-question', start: of('YOU').start, end: of('WANT').end },
      { type: 'negation', start: of('WANT').start, end: of('WANT').end },
    ]);
  });

  it('refuses face ranges outside the sentence', () => {
    for (const [from, to] of [[0, 1], [-1, 0], [1, 0], [0, 0.5]] as const) {
      const gloss: Gloss = { signs: [{ gloss: 'YOU' }], face: [{ type: 'topic', from, to }] };
      expect(() => sequence([gloss], clips)).toThrow(/topic covers signs/);
    }
  });

  it('refuses two brow tags, or two head movements, on one sign', () => {
    expect(() => sign('topic(YOU wh-question(WANT))')).toThrow(/topic and wh-question/);
    expect(() => sign('conditional(YOU yes-no-question(WANT))')).toThrow(/can't cover the same sign/);
    expect(() => sign('negation(affirmation(YOU))')).toThrow(/can't cover the same sign/);
    expect(() => sign('yes-no-question(negation(YOU))')).not.toThrow();
  });

  it('refuses empty input', () => {
    expect(() => sequence([], clips)).toThrow(SequenceError);
    expect(() => sequence([{ signs: [], face: [] }], clips)).toThrow(SequenceError);
  });
});
