"""Shared by the converters: world rotations of a source skeleton to VRM clips.

A source bone's world rotation G(t) becomes the VRM bone's world rotation
G(t) * F^-1, where F is the orientation the *source* bone has when the body
stands in the VRM T-pose. Finding F is each converter's job (its rest alignment).

VRM 1.0 normalized space: +Y up, +Z forward, the left arm along +X.
"""

import json
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation, Slerp

FPS = 30
MIN_RISE = 0.10  # metres a wrist must rise above its resting height to be signing
RAISED = 0.75  # share of the way up at which the sign counts as begun
# Notes the converters write themselves. Any other note is a signer's.
MIRRORED_NOTE = "Mirrored from a left-handed recording."
REBUILT_NOTE = "Rebuilt from raw marker and glove data, because the dataset's animation is empty."
CURLED_NOTES = {
    "Middle": "Middle finger curled by hand to match its neighbours: the recording has it straight.",
    "Little": "Little finger curled further by hand, towards the ring finger: the recording has it looser.",
}
CONVERTER_NOTES = (MIRRORED_NOTE, REBUILT_NOTE, *CURLED_NOTES.values())
MARGIN = 10  # frames kept before `in` and after `out`
CLIPS = Path(__file__).resolve().parent.parent / "public" / "clips"


class ConversionError(ValueError):
    pass


FINGERS = ["Index", "Middle", "Ring", "Little"]
FINGER_BONES = [f"Thumb{s}" for s in ("Metacarpal", "Proximal", "Distal")] + [
    f"{f}{s}" for f in FINGERS for s in ("Proximal", "Intermediate", "Distal")
]

# Child -> parent. No hips in v1. upperChest is optional in VRM, so it is left
# out and `chest` carries the whole rib cage's rotation.
PARENT = {"spine": None, "chest": "spine", "neck": "chest", "head": "neck"}
for _side in ("left", "right"):
    PARENT |= {
        f"{_side}Shoulder": "chest",
        f"{_side}UpperArm": f"{_side}Shoulder",
        f"{_side}LowerArm": f"{_side}UpperArm",
        f"{_side}Hand": f"{_side}LowerArm",
    }
    for _i, _bone in enumerate(FINGER_BONES):  # three bones per finger
        PARENT[f"{_side}{_bone}"] = f"{_side}{FINGER_BONES[_i - 1] if _i % 3 else 'Hand'}"

# Thumb direction in the T-pose, for the left hand (as in make_fingerspelling_clips.py).
LEFT_THUMB = np.array([0.76, 0.0, 0.65])


def rest_direction(bone):
    """The way an arm or hand bone points in the VRM T-pose."""
    mirror = np.array([1 if bone.startswith("left") else -1, 1, 1])
    direction = LEFT_THUMB if "Thumb" in bone else np.array([1.0, 0, 0])
    return mirror * direction / np.linalg.norm(direction)


def to_local(world):
    """World rotations {bone: (frames, 3, 3)} to rotations relative to the parent bone."""
    return {
        bone: Rotation.from_matrix(
            rot if PARENT[bone] is None else np.swapaxes(world[PARENT[bone]], -1, -2) @ rot
        )
        for bone, rot in world.items()
    }


def mirror(local):
    """Swaps left and right: a left-handed signer's sign, signed right-handed."""
    swap = {"left": "right", "right": "left"}
    out = {}
    for bone, rot in local.items():
        side = next((s for s in swap if bone.startswith(s)), None)
        name = swap[side] + bone.removeprefix(side) if side else bone
        out[name] = Rotation.from_quat(rot.as_quat() * [1, -1, -1, 1])
    return out


def curl(local, fingers):
    """Curls fingers that a recording has too straight, such as "rightMiddle".

    The middle finger goes halfway between the index and ring fingers, and the
    little finger halfway from where it is to the ring finger. This is a correction
    by hand, not captured motion, so clips that use it say so in their notes.
    """
    out = dict(local)
    for name in fingers:
        side = "left" if name.startswith("left") else "right"
        finger = name.removeprefix(side)
        if finger not in CURLED_NOTES:
            raise ConversionError(f"can't curl {name}: only the middle and little fingers")
        start = "Index" if finger == "Middle" else finger
        for segment in ("Proximal", "Intermediate", "Distal"):
            a, ring = (local[f"{side}{f}{segment}"] for f in (start, "Ring"))
            out[f"{name}{segment}"] = a * Rotation.from_rotvec((a.inv() * ring).as_rotvec() / 2)
    return out


def frame_times(times):
    """30 fps times that cover the source's time span."""
    return np.arange(int(np.floor((times[-1] - times[0]) * FPS + 1e-6)) + 1) / FPS + times[0]


def resample(local, times):
    at = np.minimum(frame_times(times), times[-1])
    return {bone: Slerp(times, rot)(at) for bone, rot in local.items()}


def to_frames(local):
    """Clip frames: [{bone: [x, y, z, w]}], with no sign flips between frames."""
    quats = {}
    for bone in sorted(local):
        q = local[bone].as_quat(canonical=False)
        flips = np.cumprod(np.where(np.sum(q[1:] * q[:-1], axis=1) < 0, -1, 1))
        q[1:] *= flips[:, None]
        quats[bone] = np.round(q if q[0, 3] >= 0 else -q, 5)
    count = len(next(iter(quats.values())))
    return [{bone: q[i].tolist() for bone, q in quats.items()} for i in range(count)]


def sign_span(rise):
    """First and last frame of the sign: when a hand is up in the signing space."""
    height = np.maximum(rise["left"], rise["right"])
    if height.max() < MIN_RISE:
        raise ConversionError("neither hand is raised, so there is no sign here")
    active = height[height > height.max() / 2]
    up = np.flatnonzero(height >= RAISED * np.median(active))
    return int(up[0]), int(up[-1])


def dominant_hand(rise):
    """The hand that is up longer, or None when both sign about equally."""
    left, right = (int((rise[s] > MIN_RISE).sum()) for s in ("left", "right"))
    if abs(left - right) <= 0.25 * max(left, right):
        return None
    return "left" if left > right else "right"


def cut(local, times, rise, first=None, last=None):
    """Resamples to 30 fps and trims to the sign: (frames, in, out).

    `rise` is each wrist's height above rest at the source's frames. `first` and
    `last` (30 fps frames) override the detected ends of the sign.
    """
    if first is None or last is None:
        at = frame_times(times)
        found = sign_span({s: np.interp(at, times, r) for s, r in rise.items()})
        first = found[0] if first is None else first
        last = found[1] if last is None else last
    start = max(first - MARGIN, 0)
    frames = to_frames(resample(local, times))[start : last + MARGIN + 1]
    return frames, first - start, last - start


def write_clip(gloss, frames, first, last, source, source_id, notes="", force=False):
    """Writes an unreviewed clip. Returns False if a signer's review is in the way."""
    if not 0 <= first <= last < len(frames):
        raise ValueError(f"{gloss}: in={first}, out={last} don't fit {len(frames)} frames")
    path = CLIPS / f"{gloss}.json"
    if path.exists() and not force:
        old = json.loads(path.read_text())
        written = old["reviewNotes"]
        for note in CONVERTER_NOTES:
            written = written.replace(note, "")
        if old["reviewed"] or old["reviewedBy"] or written.strip():
            return False
    clip = {
        "gloss": gloss,
        "fps": FPS,
        "frames": frames,
        "in": first,
        "out": last,
        "source": source,
        "sourceId": source_id,
        "reviewed": False,
        "reviewedBy": None,
        "reviewedOn": None,
        "reviewNotes": notes,
    }
    path.write_text(json.dumps(clip, separators=(",", ":")) + "\n")
    return True


def write_index():
    """Lists the dictionary's signs, for the browser: public/signs.json."""
    glosses = sorted(p.stem for p in CLIPS.glob("*.json"))
    signs = [g for g in glosses if not g.startswith("FS-") and g != "TEST-MOTION"]
    (CLIPS.parent / "signs.json").write_text(json.dumps(signs) + "\n")
