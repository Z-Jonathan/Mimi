import { Euler, MathUtils, Quaternion, Vector3 } from 'three';
import type { Rotations } from './rig';

/** The small sway of a waiting hand. `amount` 0 is none, 1 is all of it: about one degree. */
export function sway(rotations: Rotations, seconds: number, amount: number): Rotations {
  if (amount === 0) return rotations;
  const slow = Math.sin(seconds * 0.9) * amount;
  const slower = Math.sin(seconds * 0.6 + 1) * amount;
  const turn = new Quaternion().setFromEuler(new Euler(MathUtils.degToRad(slow), MathUtils.degToRad(1.4 * slower), 0));
  return {
    ...rotations,
    wrist: turn.multiply(rotations.wrist),
    position: rotations.position.clone().add(new Vector3(0, 0.012 * slow, 0)),
  };
}
