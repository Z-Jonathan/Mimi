#!/usr/bin/env python3
"""Writes public/clips/TEST-MOTION.json, the hand-made clip for the clip player.

This is NOT an ASL sign. It raises the right forearm, curls the four fingers one
after another, opens them, and lowers the arm, to exercise the arm, wrist and
finger bones. Never use it in a signed sentence.

Standard library only. Run from anywhere: python3 tools/make_test_clip.py
"""

import json
import math
from pathlib import Path

OUTPUT = Path(__file__).resolve().parent.parent / "public" / "clips" / "TEST-MOTION.json"

FPS = 30
LAST_FRAME = 105
RAISE_END = 20  # arm is up from here...
LOWER_START = 85  # ...to here

# These must match REST_POSE in src/avatar/restPose.ts, so the clip starts and
# ends exactly at rest. Upper arm and other bones are left out, so they hold rest.
REST_ELBOW = 15
REST_CURL = 10

FINGERS = ["Index", "Middle", "Ring", "Little"]
SEGMENTS = ["Proximal", "Intermediate", "Distal"]


def axis_angle(axis, degrees):
    half = math.radians(degrees) / 2
    q = [0.0, 0.0, 0.0, math.cos(half)]
    q["xyz".index(axis)] = math.sin(half)
    return q


def multiply(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return [
        aw * bx + ax * bw + ay * bz - az * by,
        aw * by - ax * bz + ay * bw + az * bx,
        aw * bz + ax * by - ay * bx + az * bw,
        aw * bw - ax * bx - ay * by - az * bz,
    ]


def ease(frame, start, end):
    """0 before start, 1 after end, smooth in between."""
    t = min(max((frame - start) / (end - start), 0.0), 1.0)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t


def frame_pose(f):
    # VRM 1.0 normalized space: +Z forward, +Y up, right arm along -X in the T-pose.
    up = ease(f, 0, RAISE_END) - ease(f, LOWER_START, LAST_FRAME)
    twist = 45 * up  # split over forearm and wrist to turn the palm to the viewer
    pose = {
        "rightLowerArm": multiply(axis_angle("y", mix(REST_ELBOW, 140, up)), axis_angle("x", twist)),
        "rightHand": axis_angle("x", twist),
    }
    for i, finger in enumerate(FINGERS):
        start = 24 + 8 * i
        curl = ease(f, start, start + 10) - ease(f, 66, 80)
        for segment in SEGMENTS:
            pose[f"right{finger}{segment}"] = axis_angle("z", mix(REST_CURL, 75, curl))
    return {bone: [round(c, 5) for c in q] for bone, q in pose.items()}


def main():
    clip = {
        "gloss": "TEST-MOTION",
        "fps": FPS,
        "frames": [frame_pose(f) for f in range(LAST_FRAME + 1)],
        "in": RAISE_END,
        "out": LOWER_START,
        "source": "hand-made",
        "sourceId": "tools/make_test_clip.py",
        "reviewed": False,
        "reviewedBy": None,
        "reviewedOn": None,
        "reviewNotes": "Not an ASL sign. Player test only.",
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(json.dumps(clip, separators=(",", ":")) + "\n")
    print(f"wrote {OUTPUT} ({len(clip['frames'])} frames)")


if __name__ == "__main__":
    main()
