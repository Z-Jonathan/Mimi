import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { REST_POSE, toModelSpace, type Quat } from './restPose';

const q = (v: Quat) => new Quaternion(...v);

/** World direction of a child bone given its parent chain, all along `tPoseDir` in the T-pose. */
function boneDirection(chain: Quat[], tPoseDir: Vector3): Vector3 {
  const world = new Quaternion();
  for (const local of chain) world.multiply(q(local));
  return tPoseDir.clone().applyQuaternion(world);
}

describe('REST_POSE', () => {
  it('contains only unit quaternions', () => {
    for (const [bone, v] of Object.entries(REST_POSE)) {
      expect(Math.hypot(...v!), bone).toBeCloseTo(1, 10);
    }
  });

  it('hangs both upper arms down and slightly out to the side (VRM 1.0 space)', () => {
    const left = boneDirection([REST_POSE.leftUpperArm!], new Vector3(1, 0, 0));
    const right = boneDirection([REST_POSE.rightUpperArm!], new Vector3(-1, 0, 0));
    expect(left.y).toBeLessThan(-0.9);
    expect(right.y).toBeLessThan(-0.9);
    expect(left.x).toBeGreaterThan(0);
    expect(right.x).toBeLessThan(0);
  });

  it('bends both forearms forward, toward the viewer (+Z)', () => {
    const left = boneDirection(
      [REST_POSE.leftUpperArm!, REST_POSE.leftLowerArm!],
      new Vector3(1, 0, 0),
    );
    const right = boneDirection(
      [REST_POSE.rightUpperArm!, REST_POSE.rightLowerArm!],
      new Vector3(-1, 0, 0),
    );
    expect(left.z).toBeGreaterThan(0.1);
    expect(right.z).toBeGreaterThan(0.1);
    expect(left.y).toBeLessThan(-0.8);
  });

  it('is mirror-symmetric between left and right', () => {
    const mirror = ([x, y, z, w]: Quat): Quat => [x, -y, -z, w]; // reflect across the YZ plane
    for (const [bone, v] of Object.entries(REST_POSE)) {
      if (!bone.startsWith('left')) continue;
      const other = REST_POSE[bone.replace(/^left/, 'right') as keyof typeof REST_POSE];
      expect(other, bone).toBeDefined();
      mirror(v!).forEach((c, i) => expect(other![i]).toBeCloseTo(c, 10));
    }
  });
});

describe('toModelSpace', () => {
  const sample: Quat = [0.1, 0.2, 0.3, Math.sqrt(1 - 0.14)];

  it('leaves VRM 1.0 rotations unchanged', () => {
    expect(toModelSpace(sample, '1')).toEqual(sample);
  });

  it('turns VRM 0.x rotations 180° about Y', () => {
    const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);
    const expected = turn.clone().multiply(q(sample)).multiply(turn.clone().invert());
    const got = toModelSpace(sample, '0');
    expected.toArray().forEach((c, i) => expect(got[i]).toBeCloseTo(c, 10));
  });

  it('makes the rest pose hang the arms down on a VRM 0.x model (which faces -Z)', () => {
    // In VRM 0.x normalized space the avatar's left arm points along -X in the T-pose.
    const upper = toModelSpace(REST_POSE.leftUpperArm!, '0');
    const lower = toModelSpace(REST_POSE.leftLowerArm!, '0');
    const forearm = boneDirection([upper, lower], new Vector3(-1, 0, 0));
    expect(forearm.y).toBeLessThan(-0.8);
    expect(forearm.z).toBeLessThan(-0.1); // forward for a model facing -Z
  });
});
