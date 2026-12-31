import { expect, it } from 'vitest';
import { LETTERS } from './letters';
import { alongPath, drawnPath } from './path';
import { firstPoint, toPoints } from './rig';

it.each(['J', 'Z'])('the arrow for %s starts and ends where the fingertip does', (name) => {
  const { pose, path } = LETTERS[name]!;
  const tipAt = (t: number) => toPoints(alongPath(pose, path!)(t))[firstPoint(path!.finger) + 3]!;
  const line = drawnPath(path!);
  expect(line[0]!.length()).toBe(0);
  expect(line.at(-1)!.distanceTo(tipAt(1).sub(tipAt(0)))).toBeCloseTo(0, 6);
});
