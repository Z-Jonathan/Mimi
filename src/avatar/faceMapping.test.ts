import { describe, expect, it } from 'vitest';
import avatarFace from '../../public/avatars/AvatarSample_A.face.json';
import type { FaceFrame } from '../motion/clip';
import {
  FaceMappingError,
  findUnknownTargets,
  findUnmappedFace,
  findUnmappedTags,
  keepKnownTargets,
  parseFaceMapping,
} from './faceMapping';

const valid = {
  avatar: 'Test',
  tags: {
    'yes-no-question': [{ morph: 'Fcl_BRW_Surprised', weight: 1 }],
    'wh-question': [{ expression: 'angry', weight: 0.5 }],
  },
  arkit: { browInnerUp: [{ morph: 'Fcl_BRW_Surprised', weight: 0.6 }] },
};

describe('parseFaceMapping', () => {
  it('accepts a valid file', () => {
    const m = parseFaceMapping(valid);
    expect(m.tags['yes-no-question']).toEqual([{ morph: 'Fcl_BRW_Surprised', weight: 1 }]);
    expect(m.tags['wh-question']).toEqual([{ expression: 'angry', weight: 0.5 }]);
    expect(m.arkit.browInnerUp).toHaveLength(1);
  });

  it.each([
    ['a non-object', 42, /JSON object/],
    ['a missing avatar name', { ...valid, avatar: '' }, /"avatar"/],
    ['an unknown face tag', { ...valid, tags: { surprise: [] } }, /unknown face tag "surprise"/],
    ['a weight above 1', { ...valid, arkit: { x: [{ morph: 'a', weight: 2 }] } }, /arkit\.x\[0\]\.weight/],
    ['a target with both morph and expression', { ...valid, arkit: { x: [{ morph: 'a', expression: 'b', weight: 1 }] } }, /exactly one/],
    ['a target with neither', { ...valid, arkit: { x: [{ weight: 1 }] } }, /exactly one/],
  ])('rejects %s', (_label, input, message) => {
    expect(() => parseFaceMapping(input)).toThrow(FaceMappingError);
    expect(() => parseFaceMapping(input)).toThrow(message);
  });
});

describe('findUnmappedTags', () => {
  it('lists brow tags with no targets, but not head-only tags', () => {
    const m = parseFaceMapping(valid);
    expect(findUnmappedTags(m)).toEqual(['topic', 'conditional']);
  });
});

describe('findUnknownTargets', () => {
  it('reports morphs and expressions the avatar lacks', () => {
    const m = parseFaceMapping(valid);
    expect(findUnknownTargets(m, { morph: () => false, expression: () => true })).toEqual([
      'morph "Fcl_BRW_Surprised"',
    ]);
    expect(findUnknownTargets(m, { morph: () => true, expression: () => true })).toEqual([]);
  });
});

describe('committed face files', () => {
  const files = Object.entries(
    import.meta.glob<unknown>('../../public/avatars/*.face.json', { eager: true, import: 'default' }),
  );

  it('exist', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files)('%s parses and names its own avatar', (path, json) => {
    const m = parseFaceMapping(json);
    expect(m.avatar).toBe(path.split('/').pop()!.replace(/\.face\.json$/, ''));
  });
});

describe('findUnmappedFace', () => {
  const m = parseFaceMapping(valid);

  it('names the tags and ARKit weights the avatar cannot show', () => {
    const faceTags = (['topic', 'wh-question', 'negation'] as const).map((type) => ({ type, start: 0, end: 1 }));
    const clipFace: FaceFrame[] = [{ browInnerUp: 1, jawOpen: 0 }, { cheekPuff: 0.2 }];
    expect(findUnmappedFace(m, { faceTags, clipFace })).toEqual(['topic', 'cheekPuff']);
  });

  it('counts targets the avatar lacks as unmapped', () => {
    const known = keepKnownTargets(m, { morph: () => false, expression: () => true });
    const faceTags = (['yes-no-question', 'wh-question'] as const).map((type) => ({ type, start: 0, end: 1 }));
    expect(findUnmappedFace(known, { faceTags, clipFace: [] })).toEqual(['yes-no-question']);
  });
});

describe('AvatarSample_A.face.json', () => {
  it('maps every brow tag', () => {
    expect(findUnmappedTags(parseFaceMapping(avatarFace))).toEqual([]);
  });
});
