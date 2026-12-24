import { describe, expect, it } from 'vitest';
import { findMissingFingerBones, REQUIRED_FINGER_BONES } from './bones';

describe('REQUIRED_FINGER_BONES', () => {
  it('lists 15 unique bones per hand', () => {
    expect(REQUIRED_FINGER_BONES).toHaveLength(30);
    expect(new Set(REQUIRED_FINGER_BONES).size).toBe(30);
    expect(REQUIRED_FINGER_BONES.filter((b) => b.startsWith('left'))).toHaveLength(15);
  });

  it('uses VRM 1.0 thumb names', () => {
    expect(REQUIRED_FINGER_BONES).toContain('leftThumbMetacarpal');
    expect(REQUIRED_FINGER_BONES).toContain('rightThumbDistal');
    expect(REQUIRED_FINGER_BONES).not.toContain('leftThumbIntermediate');
  });
});

describe('findMissingFingerBones', () => {
  it('returns nothing when every bone exists', () => {
    expect(findMissingFingerBones(() => true)).toEqual([]);
  });

  it('reports exactly the missing bones', () => {
    const absent = new Set(['leftRingDistal', 'rightThumbMetacarpal']);
    expect(findMissingFingerBones((b) => !absent.has(b))).toEqual([
      'leftRingDistal',
      'rightThumbMetacarpal',
    ]);
  });
});
