#!/usr/bin/env python3
"""Writes public/clips/FS-A.json ... FS-Z.json, the fingerspelling letters.

These handshapes are hand-made drafts of the ASL manual alphabet. None of them
counts as correct until a fluent signer has reviewed it, so new clips are written
with `reviewed: false`. A clip that a signer has already reviewed is left alone
unless you pass --force, because regenerating it throws the review away.

To adjust a letter, edit its entry in LETTERS (or MOVES for J and Z) and rerun:

    python3 tools/make_fingerspelling_clips.py [--force] [LETTER ...]

Standard library only.
"""

import argparse
import json
import math
from pathlib import Path

CLIPS = Path(__file__).resolve().parent.parent / "public" / "clips"
FPS = 30
LEAD = 12  # frames from rest to the letter, and back
HOLD = 10  # frames a still letter is held
FINGERS = ["Index", "Middle", "Ring", "Little"]
SEGMENTS = ["Proximal", "Intermediate", "Distal"]

# --- Vectors and quaternions [x, y, z, w] -----------------------------------


def add(a, b):
    return [x + y for x, y in zip(a, b)]


def sub(a, b):
    return [x - y for x, y in zip(a, b)]


def scale(a, s):
    return [x * s for x in a]


def dot(a, b):
    return sum(x * y for x, y in zip(a, b))


def cross(a, b):
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


def unit(a):
    return scale(a, 1 / math.sqrt(dot(a, a)))


def turn(axis, degrees):
    half = math.radians(degrees) / 2
    return scale(unit(axis), math.sin(half)) + [math.cos(half)]


def mul(*qs):
    out = [0.0, 0.0, 0.0, 1.0]
    for q in qs:
        av, aw, bv, bw = out[:3], out[3], q[:3], q[3]
        v = add(add(scale(bv, aw), scale(av, bw)), cross(av, bv))
        out = v + [aw * bw - dot(av, bv)]
    return out


def inv(q):
    return [-q[0], -q[1], -q[2], q[3]]


def rotate(q, v):
    return mul(q, list(v) + [0.0], inv(q))[:3]


def slerp(a, b, t):
    d = dot(a, b)
    if d < 0:
        b, d = scale(b, -1), -d
    if d > 0.9999:
        return unit(add(scale(a, 1 - t), scale(b, t)))
    angle = math.acos(d)
    return unit(add(scale(a, math.sin((1 - t) * angle)), scale(b, math.sin(t * angle))))


def ease(t):
    t = min(max(t, 0.0), 1.0)
    return t * t * (3 - 2 * t)


X, Y, Z = [1, 0, 0], [0, 1, 0], [0, 0, 1]

# --- Arm --------------------------------------------------------------------
# VRM 1.0 normalized space: +Z is forward, +Y up, and the right arm lies along
# -X in the T-pose with the palm down (-Y) and the thumb side forward (+Z).
# Lengths are the v1 avatar's, in metres. Clips store only rotations, so other
# avatars get the same pose, scaled to their own arms.

SHOULDER = [-0.080, 1.247, -0.021]
UPPER_ARM = 0.254
FOREARM = 0.227
ELBOW_POLE = [-0.55, -1.0, -0.1]  # the elbow hangs down and slightly out
FOREARM_TWIST_SHARE = 0.6  # how much palm rotation the forearm takes, vs the wrist


def frame(fingers, palm):
    """World rotation that points the fingers and the palm in these directions."""
    x = scale(unit(fingers), -1)
    y = unit(scale(sub(palm, scale(x, dot(palm, x))), -1))
    z = cross(x, y)
    m = [[x[i], y[i], z[i]] for i in range(3)]
    trace = m[0][0] + m[1][1] + m[2][2]
    if trace > 0:
        s = 2 * math.sqrt(trace + 1)
        return [(m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s, s / 4]
    i = max(range(3), key=lambda k: m[k][k])
    j, k = (i + 1) % 3, (i + 2) % 3
    s = 2 * math.sqrt(1 + m[i][i] - m[j][j] - m[k][k])
    q = [0.0] * 4
    q[i], q[j], q[k] = s / 4, (m[j][i] + m[i][j]) / s, (m[k][i] + m[i][k]) / s
    q[3] = (m[k][j] - m[j][k]) / s
    return q


def arm_pose(wrist, hand, pole=ELBOW_POLE):
    """Arm rotations that put the wrist at `wrist` with world rotation `hand`."""
    reach = sub(wrist, SHOULDER)
    dist = math.sqrt(dot(reach, reach))
    along = unit(reach)
    out = unit(sub(pole, scale(along, dot(pole, along))))
    cos_s = (UPPER_ARM**2 + dist**2 - FOREARM**2) / (2 * UPPER_ARM * dist)
    if abs(cos_s) > 1:
        raise ValueError(f"the wrist target {wrist} is out of reach")
    upper_dir = add(scale(along, cos_s), scale(out, math.sqrt(1 - cos_s**2)))
    fore_dir = unit(sub(reach, scale(upper_dir, UPPER_ARM)))

    # The elbow is a hinge about the upper arm's Y axis, bending toward its +Z.
    side = unit(sub(fore_dir, scale(upper_dir, dot(fore_dir, upper_dir))))
    upper = frame(upper_dir, cross(upper_dir, scale(side, -1)))
    bend = turn(Y, math.degrees(math.acos(dot(upper_dir, fore_dir))))
    to_hand = mul(inv(mul(upper, bend)), hand)
    twist = 2 * math.degrees(math.atan2(to_hand[0], to_hand[3]))
    twist = (twist + 180) % 360 - 180
    lower = mul(bend, turn(X, twist * FOREARM_TWIST_SHARE))
    return {
        "rightUpperArm": upper,
        "rightLowerArm": lower,
        "rightHand": mul(inv(mul(upper, lower)), hand),
    }


# --- Hand -------------------------------------------------------------------

THUMB = [-0.76, 0.0, 0.65]  # direction of the thumb in the T-pose
THUMB_TO_PALM = [0.65, 0.0, 0.76]


def hand_pose(shape):
    pose = {}
    for finger in FINGERS:
        base, middle, tip, spread = shape[finger]
        pose[f"right{finger}Proximal"] = mul(turn(Y, spread), turn(Z, base))
        pose[f"right{finger}Intermediate"] = turn(Z, middle)
        pose[f"right{finger}Distal"] = turn(Z, tip)
    swing, palmar, roll, base, tip = shape["Thumb"]
    pose["rightThumbMetacarpal"] = mul(turn(Y, swing), turn(THUMB_TO_PALM, palmar), turn(THUMB, roll))
    pose["rightThumbProximal"] = turn(Y, -base)
    pose["rightThumbDistal"] = turn(Y, -tip)
    return pose


# Finger: (knuckle, middle joint, end joint, spread), in degrees.
#   Bends curl toward the palm. Positive spread leans toward the thumb side.
# Thumb: (swing, palmar, roll, middle joint, end joint), in degrees.
#   Swing: + away from the fingers, - toward them. Palmar: out in front of the palm.
STRAIGHT = (0, 0, 0, 0)
FIST = (85, 100, 60, 0)


def shape(thumb, index=FIST, middle=FIST, ring=FIST, little=FIST):
    return dict(zip(["Thumb", *FINGERS], [thumb, index, middle, ring, little]))


# Placement: (wrist position, finger direction, palm direction, elbow pole).
# The hand stays beside the right shoulder, a little in front of it. Letters that
# point sideways or down move the wrist so that the hand itself stays put.
WRIST = [-0.215, 1.215, 0.150]
PALM_OUT = (WRIST, [0, 1, 0.05], [0, 0, 1], ELBOW_POLE)
PALM_SIDE = (WRIST, [0, 1, 0.1], [0.9, 0, 0.45], ELBOW_POLE)
ACROSS = ([-0.270, 1.235, 0.150], [1, 0.1, 0.25], [0.2, 0, -1], ELBOW_POLE)
DOWN_P = ([-0.240, 1.270, 0.130], [0.4, -0.45, 0.8], [0.1, -0.85, -0.5], [-0.8, -1, 0])
DOWN_Q = ([-0.230, 1.290, 0.130], [0.2, -0.7, 0.7], [0.1, -0.7, -0.7], [-0.8, -0.8, 0])

# letter: (handshape, placement). J and Z also move: see MOVES.
LETTERS = {
    "A": (shape((-2, -1, 3, 46, 20)), PALM_OUT),
    "B": (
        shape((-23, 3, 14, 65, 75), index=STRAIGHT, middle=STRAIGHT, ring=STRAIGHT, little=STRAIGHT),
        PALM_OUT,
    ),
    "C": (
        shape((-40, 45, -3, 0, 7), index=(35, 45, 30, -3), middle=(35, 45, 30, 0), ring=(35, 45, 30, 3), little=(35, 45, 30, 6)),
        PALM_SIDE,
    ),
    "D": (
        shape((-19, 3, 37, 65, 80), index=STRAIGHT, middle=(60, 62, 35, 0), ring=(63, 65, 35, 0), little=(66, 67, 35, 3)),
        PALM_OUT,
    ),
    "E": (
        shape((-35, 52, -30, 65, 80), index=(45, 100, 30, 0), middle=(45, 100, 30, 0), ring=(45, 100, 30, 0), little=(45, 100, 30, 3)),
        PALM_OUT,
    ),
    "F": (
        shape((4, 6, 30, 65, 80), index=(58, 58, 30, 0), middle=(3, 3, 3, 0), ring=(0, 0, 0, -8), little=(0, 0, 0, -16)),
        PALM_OUT,
    ),
    "G": (shape((-11, 16, 0, 34, 20), index=STRAIGHT), ACROSS),
    "H": (shape((-24, 25, 17, 64, 31), index=(0, 0, 0, -1), middle=(0, 0, 0, 1)), ACROSS),
    "I": (shape((-5, 36, 10, 62, 47), little=(0, 0, 0, -3)), PALM_OUT),
    "J": (shape((-5, 36, 10, 62, 47), little=(0, 0, 0, -3)), PALM_OUT),
    "K": (shape((-32, 5, 11, 5, 30), index=(0, 0, 0, 4), middle=(42, 5, 3, -2)), PALM_OUT),
    "L": (shape((12, 0, 0, 0, 0), index=STRAIGHT), PALM_OUT),
    "M": (
        shape((-43, 38, -30, 30, 63), index=(72, 88, 25, 0), middle=(72, 88, 25, 0), ring=(72, 88, 25, 0)),
        PALM_OUT,
    ),
    "N": (shape((-31, 37, -30, 29, 67), index=(72, 88, 25, 0), middle=(72, 88, 25, 0)), PALM_OUT),
    "O": (
        shape((-31, -4, 55, 65, 69), index=(58, 54, 32, -4), middle=(59, 54, 32, 0), ring=(54, 50, 30, 5), little=(46, 44, 28, 10)),
        PALM_SIDE,
    ),
    "P": (shape((-32, 5, 11, 5, 30), index=(0, 0, 0, 4), middle=(42, 5, 3, -2)), DOWN_P),
    "Q": (shape((-11, 16, 0, 34, 20), index=STRAIGHT), DOWN_Q),
    "R": (shape((-24, 25, 17, 64, 31), index=(8, 0, 0, -9), middle=(0, 6, 4, 9)), PALM_OUT),
    "S": (shape((-21, 21, 25, 56, 51)), PALM_OUT),
    "T": (shape((-7, 28, -10, 51, 36), index=(72, 88, 25, 3)), PALM_OUT),
    "U": (shape((-24, 25, 17, 64, 31), index=(0, 0, 0, -1), middle=(0, 0, 0, 1)), PALM_OUT),
    "V": (shape((-24, 25, 17, 64, 31), index=(0, 0, 0, 9), middle=(0, 0, 0, -9)), PALM_OUT),
    "W": (
        shape((-44, 10, -1, 57, 73), index=(0, 0, 0, 11), middle=STRAIGHT, ring=(0, 0, 0, -11), little=(62, 72, 40, 4)),
        PALM_OUT,
    ),
    "X": (shape((-12, 30, 15, 62, 44), index=(12, 85, 55, 0)), PALM_OUT),
    "Y": (shape((12, 5, 0, 0, -5), little=(0, 0, 0, -16)), PALM_OUT),
    "Z": (shape((-12, 30, 15, 62, 44), index=STRAIGHT), PALM_OUT),
}


# --- Moving letters ---------------------------------------------------------


# Key poses: (time 0-1, wrist offset from WRIST, finger direction, palm direction).
# Both letters are drawn from the signer's own point of view, so a viewer sees
# them mirrored. The signer's right is -X.
MOVES = {
    # The little finger draws a J: down, then a hook to the signer's left as the
    # forearm turns the palm inward.
    "J": {
        "frames": 20,
        "corners": False,
        "keys": [
            (0.0, [0, 0, 0], [0, 1, 0.05], [0, 0, 1]),
            (0.4, [0, -0.035, 0.02], [0, 0.4, 0.9], [0.4, -0.8, 0.4]),
            (0.7, [0.015, -0.05, 0.02], [0.2, 0.3, 0.9], [0.95, -0.1, -0.2]),
            (1.0, [0.04, -0.035, 0], [0.6, 0.75, 0.3], [0.3, 0.15, -0.95]),
        ],
    },
    # The index finger draws a Z: across to the right, diagonally down to the
    # left, across to the right again.
    "Z": {
        "frames": 26,
        "corners": True,
        "keys": [
            (0.0, [0.045, 0.03, 0], [0, 0.8, 0.6], [0, -0.6, 0.8]),
            (0.3, [-0.055, 0.03, 0], [0, 0.8, 0.6], [0, -0.6, 0.8]),
            (0.7, [0.045, -0.07, 0], [0, 0.8, 0.6], [0, -0.6, 0.8]),
            (1.0, [-0.055, -0.07, 0], [0, 0.8, 0.6], [0, -0.6, 0.8]),
        ],
    },
}
MOVE_PAUSE = 3  # frames held still before and after the movement


def catmull_rom(p0, p1, p2, p3, t):
    return [
        0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t**2 + (3 * b - a - 3 * c + d) * t**3)
        for a, b, c, d in zip(p0, p1, p2, p3)
    ]


def move_arm(move, t):
    """Arm rotations at time `t` (0-1) of a moving letter."""
    keys = move["keys"]
    if not move["corners"]:
        t = ease(t)
    i = max(k for k in range(len(keys) - 1) if keys[k][0] <= t)
    a, b = keys[i], keys[i + 1]
    u = (t - a[0]) / (b[0] - a[0])
    if move["corners"]:  # slow down into each corner, and draw straight lines
        u = ease(u)
        offset = add(scale(a[1], 1 - u), scale(b[1], u))
    else:
        before, after = keys[max(i - 1, 0)], keys[min(i + 2, len(keys) - 1)]
        offset = catmull_rom(before[1], a[1], b[1], after[1], u)
    hand = slerp(frame(a[2], a[3]), frame(b[2], b[3]), u)
    return arm_pose(add(WRIST, offset), hand)


# --- Clips ------------------------------------------------------------------

# Must match REST_POSE in src/avatar/restPose.ts, so clips start and end at rest.
REST = {
    "rightUpperArm": turn(Z, 70),
    "rightLowerArm": turn(Y, 15),
    **{f"right{f}{s}": turn(Z, 10) for f in FINGERS for s in SEGMENTS},
}


def blend(a, b, t):
    rest = [0, 0, 0, 1]
    return {bone: slerp(a.get(bone, rest), b.get(bone, rest), t) for bone in {**a, **b}}


def letter_poses(letter):
    """The poses of the letter itself, without the way in from rest and back."""
    handshape, (wrist, fingers, palm, pole) = LETTERS[letter]
    hand = hand_pose(handshape)
    if letter not in MOVES:
        return [{**arm_pose(wrist, frame(fingers, palm), pole), **hand}] * HOLD
    move = MOVES[letter]
    times = [f / move["frames"] for f in range(move["frames"] + 1)]
    times = [0.0] * MOVE_PAUSE + times + [1.0] * MOVE_PAUSE
    return [{**move_arm(move, t), **hand} for t in times]


def make_clip(letter):
    poses = letter_poses(letter)
    lead_in = [blend(REST, poses[0], ease(f / LEAD)) for f in range(LEAD)]
    lead_out = [blend(poses[-1], REST, ease(f / LEAD)) for f in range(1, LEAD + 1)]
    frames = lead_in + poses + lead_out
    return {
        "gloss": f"FS-{letter}",
        "fps": FPS,
        "frames": [{b: [round(c, 5) for c in p[b]] for b in sorted(p)} for p in frames],
        "in": LEAD,
        "out": LEAD + len(poses) - 1,
        "source": "hand-made",
        "sourceId": "tools/make_fingerspelling_clips.py",
        "reviewed": False,
        "reviewedBy": None,
        "reviewedOn": None,
        "reviewNotes": "",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("letters", nargs="*", metavar="LETTER", help="default: all 26")
    parser.add_argument("--force", action="store_true", help="also overwrite reviewed clips")
    args = parser.parse_args()
    letters = [a.upper() for a in args.letters] or sorted(LETTERS)
    unknown = [a for a in letters if a not in LETTERS]
    if unknown:
        parser.error(f"not a letter A-Z: {', '.join(unknown)}")

    CLIPS.mkdir(parents=True, exist_ok=True)
    for letter in letters:
        path = CLIPS / f"FS-{letter}.json"
        if path.exists() and not args.force:
            old = json.loads(path.read_text())
            if old["reviewed"] or old["reviewNotes"]:
                print(f"kept {path.name}: it has a signer's review (--force overwrites it)")
                continue
        path.write_text(json.dumps(make_clip(letter), separators=(",", ":")) + "\n")
        print(f"wrote {path.name}")


if __name__ == "__main__":
    main()
