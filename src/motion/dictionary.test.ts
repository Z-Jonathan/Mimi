import { describe, expect, it } from 'vitest';
import signs from '../../public/signs.json';
import { REQUIRED_FINGER_BONES } from '../avatar/bones';
import { parseClip } from './clip';

// clip.test.ts already checks that every clip is valid.
const files = import.meta.glob<unknown>('../../public/clips/*.json', { eager: true, import: 'default' });

describe('the sign dictionary', () => {
  it('lists every clip in signs.json, apart from letters and the test clip', () => {
    const glosses = Object.keys(files).map((path) => path.split('/').pop()!.replace('.json', ''));
    const expected = glosses.filter((g) => !g.startsWith('FS-') && g !== 'TEST-MOTION');
    expect(signs).toEqual(expected.sort());
  });

  it.each(signs)('%s poses every finger of both hands', (gloss) => {
    const clip = parseClip(files[`../../public/clips/${gloss}.json`]);
    for (const frame of clip.frames) {
      expect(REQUIRED_FINGER_BONES.filter((bone) => !frame[bone])).toEqual([]);
    }
  });
});
