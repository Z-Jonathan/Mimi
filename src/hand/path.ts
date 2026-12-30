import { CatmullRomCurve3, Vector3 } from 'three';
import type { HandPose, LetterPath } from './letters';
import { blend, firstPoint, toPoints, toRotations, type Rotations } from './rig';

const ease = (t: number): number => t * t * (3 - 2 * t);

/** The hand at time `t` (0–1) of a moving letter. The wrist goes wherever the fingertip's path needs it. */
export function alongPath(pose: HandPose, path: LetterPath): (t: number) => Rotations {
  const start = toRotations(pose);
  const tip = firstPoint(path.finger) + 3;
  const origin = toPoints(start)[tip]!;
  const keys = [
    { at: 0, rotations: start, tip: new Vector3() },
    ...path.keys.map(({ at, tip, wrist }) => ({ at, rotations: toRotations({ ...pose, wrist }), tip: new Vector3(...tip) })),
  ];
  const curve = drawnLine(keys.map((k) => k.tip), path.corners);

  return (time) => {
    const t = path.corners ? time : ease(time);
    let i = 0;
    while (i < keys.length - 2 && t > keys[i + 1]!.at) i++;
    const [a, b] = [keys[i]!, keys[i + 1]!];
    const share = (t - a.at) / (b.at - a.at);
    const u = path.corners ? ease(share) : share;
    const rotations = blend(a.rotations, b.rotations, u);
    const wanted = curve(i, u).add(origin);
    rotations.position.add(wanted.sub(toPoints(rotations)[tip]!));
    return rotations;
  };
}

/** The line the fingertip draws, from the origin. For showing it as an arrow. */
export function drawnPath({ keys, corners }: LetterPath): Vector3[] {
  const points = [new Vector3(), ...keys.map(({ tip }) => new Vector3(...tip))];
  return corners ? points : new CatmullRomCurve3(points).getPoints(24);
}

/** The point `u` (0–1) of the way from corner `i` to the next. */
function drawnLine(corners: Vector3[], straight: boolean): (i: number, u: number) => Vector3 {
  if (straight) return (i, u) => corners[i]!.clone().lerp(corners[i + 1]!, u);
  const curve = new CatmullRomCurve3(corners);
  return (i, u) => curve.getPoint((i + u) / (corners.length - 1));
}
