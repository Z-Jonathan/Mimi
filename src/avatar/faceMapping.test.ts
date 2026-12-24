import { describe, expect, it } from 'vitest';
import {
  FaceMappingError,
  findUnknownTargets,
  findUnmappedTags,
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
