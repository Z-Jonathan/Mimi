import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { MotionPlayer, motionDuration, samplePose, type Motion } from './motionPlayer';
import { REST_POSE, type Quat } from './restPose';

const aboutZ = (degrees: number): Quat => {
  const q = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), (degrees * Math.PI) / 180);
  return [q.x, q.y, q.z, q.w];
};

/** Compares rotations, so q and -q count as equal. */
function expectSameRotation(got: Quat | undefined, want: Quat): void {
  expect(got).toBeDefined();
  // 1 - |dot| rather than angleTo(), which loses precision near zero.
  expect(Math.abs(new Quaternion(...got!).dot(new Quaternion(...want)))).toBeCloseTo(1, 10);
}

const motion: Motion = {
  fps: 30,
  frames: [{ head: aboutZ(0) }, { head: aboutZ(90) }, { head: aboutZ(60) }],
};

describe('samplePose', () => {
  it('returns stored frames exactly on frame times', () => {
    expectSameRotation(samplePose(motion, 1 / 30).head, aboutZ(90));
  });

  it('slerps between frames', () => {
    // A third of the way: a plain lerp would not give exactly 30 degrees.
    expectSameRotation(samplePose(motion, 1 / 90).head, aboutZ(30));
  });

  it('clamps before the start and after the end', () => {
    expectSameRotation(samplePose(motion, -1).head, aboutZ(0));
    expectSameRotation(samplePose(motion, 99).head, aboutZ(60));
  });

  it('takes the short way round when a quaternion flips sign', () => {
    const negated = aboutZ(40).map((c) => -c) as Quat;
    const flipped: Motion = { fps: 30, frames: [{ head: aboutZ(20) }, { head: negated }] };
    expectSameRotation(samplePose(flipped, 1 / 60).head, aboutZ(30));
  });

  it('holds the rest pose for bones no frame mentions', () => {
    expect(samplePose(motion, 0).leftUpperArm).toEqual(REST_POSE.leftUpperArm);
  });

  it('blends toward the rest pose when a bone is missing from one frame', () => {
    // The rest pose puts rightUpperArm at 70 degrees about Z.
    const partial: Motion = { fps: 30, frames: [{ rightUpperArm: aboutZ(10) }, {}] };
    expectSameRotation(samplePose(partial, 1 / 60).rightUpperArm, aboutZ(40));
    expectSameRotation(samplePose(partial, 1 / 30).rightUpperArm, aboutZ(70));
  });
});

describe('MotionPlayer', () => {
  it('shows the rest pose when nothing plays', () => {
    expect(new MotionPlayer().update(0.1)).toEqual(REST_POSE);
  });

  it('plays once, then returns to the rest pose', () => {
    const player = new MotionPlayer();
    player.play(motion);
    expectSameRotation(player.update(1 / 30).head, aboutZ(0));
    expectSameRotation(player.update(1).head, aboutZ(90));
    expect(player.playing).toBe(false);
    expect(player.update(0.1)).toEqual(REST_POSE);
  });

  it('wraps around when looping', () => {
    const player = new MotionPlayer();
    player.play(motion, { loop: true });
    player.update(motionDuration(motion) + 1 / 30);
    expectSameRotation(player.update(0).head, aboutZ(90));
    expect(player.playing).toBe(true);
  });

  it('stops on request', () => {
    const player = new MotionPlayer();
    player.play(motion, { loop: true });
    player.stop();
    expect(player.update(0)).toEqual(REST_POSE);
  });

  it('shows a single-frame motion once', () => {
    const player = new MotionPlayer();
    player.play({ fps: 30, frames: [{ head: aboutZ(45) }] });
    expectSameRotation(player.update(1 / 60).head, aboutZ(45));
    expect(player.playing).toBe(false);
  });
});

describe('MotionPlayer.frame', () => {
  it('follows the frame on show and is null when stopped', () => {
    const player = new MotionPlayer();
    expect(player.frame).toBeNull();
    player.play({ fps: 30, frames: [{}, {}, {}] });
    expect(player.frame).toBe(0);
    player.update(1.5 / 30);
    expect(player.frame).toBe(1);
    expect(player.position).toBeCloseTo(1.5);
    player.stop();
    expect(player.frame).toBeNull();
  });
});
