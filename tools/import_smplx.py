"""Converts one SMPL-X motion (SignAvatars layout) to a dictionary clip.

    uv run import_smplx.py MOTION --gloss GLOSS --source NAME --source-id ID \\
        --fps 24 --model ../data/raw/smplx/SMPLX_NEUTRAL.npz --no-flat-hand-mean

MOTION is a .npy file, or a SignAvatars .pkl with a `smplx` array. Each row starts
with 156 axis-angle numbers: root (3), body (63), left hand (45), right hand (45).
The dataset and the SMPL-X model each have their own license: record them in
data/LICENSES.md first, and check that converted clips may be redistributed.
"""

import argparse
import pickle
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation

import retarget
from retarget import ConversionError

# SMPL-X joint order: 22 body joints, jaw and eyes, then 15 per hand. The motion
# array leaves out the jaw and eyes, so joint numbers differ between the two.
BODY_PARENT = [-1, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9, 12, 13, 14, 16, 17, 18, 19]
HAND_ORDER = ["Index", "Middle", "Little", "Ring", "Thumb"]
FIRST_HAND = {"left": 22, "right": 37}  # in the motion array
MODEL_HAND = {"left": 25, "right": 40}  # in the model's joints
WRIST = {"left": 20, "right": 21}

# spine1 and spine2 fold into `spine`, as in import_3dlex.py.
BONES = {"spine": 6, "chest": 9, "neck": 12, "head": 15}
for _i, _side in enumerate(("left", "right")):
    BONES |= {
        f"{_side}Shoulder": 13 + _i,
        f"{_side}UpperArm": 16 + _i,
        f"{_side}LowerArm": 18 + _i,
        f"{_side}Hand": WRIST[_side],
    }
    for _f, _finger in enumerate(HAND_ORDER):
        _names = [b for b in retarget.FINGER_BONES if b.startswith(_finger)]
        for _s, _name in enumerate(_names):
            BONES[f"{_side}{_name}"] = FIRST_HAND[_side] + 3 * _f + _s

PARENTS = BODY_PARENT + [
    WRIST[side] if s == 0 else FIRST_HAND[side] + 3 * f + s - 1
    for side in ("left", "right")
    for f in range(5)
    for s in range(3)
]
JOINTS = len(PARENTS)  # 52


class _NumpyOnly(pickle.Unpickler):
    """Pickles can run code when loaded. This one only builds numpy arrays."""

    ALLOWED = {"_reconstruct", "ndarray", "dtype", "scalar", "_frombuffer"}

    def find_class(self, module, name):
        if module.split(".")[0] == "numpy" and name in self.ALLOWED:
            return super().find_class(module, name)
        raise pickle.UnpicklingError(f"refusing to load {module}.{name}")


def load_motion(path):
    """(frames, 52, 3) axis-angle rotations."""
    if path.suffix == ".npy":
        data = np.load(path, allow_pickle=False)
    elif path.suffix == ".pkl":
        with path.open("rb") as file:
            data = np.asarray(_NumpyOnly(file).load()["smplx"])
    else:
        raise ConversionError(f"{path.name}: expected a .npy or .pkl file")
    if data.ndim != 2 or data.shape[1] < 3 * JOINTS or len(data) < 2:
        raise ConversionError(f"{path.name}: expected (frames, >= {3 * JOINTS}), got {data.shape}")
    return data[:, : 3 * JOINTS].reshape(-1, JOINTS, 3).astype(float)


def load_model(path):
    """Rest joints (52, 3) and the mean hand poses {side: (15, 3)} of an SMPL-X .npz."""
    with np.load(path, allow_pickle=False) as model:
        joints = model["J_regressor"] @ model["v_template"]
        means = {s: model[f"hands_mean{s[0]}"].reshape(15, 3) for s in ("left", "right")}
    keep = list(range(22)) + [MODEL_HAND[s] + i for s in ("left", "right") for i in range(15)]
    return joints[keep], means


def swing(a, b):
    """The shortest rotation that turns direction `a` to direction `b`."""
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b)
    axis = np.cross(a, b)
    sine = np.linalg.norm(axis)
    if sine < 1e-9:
        if a @ b < 0:
            raise ConversionError("a rest bone points opposite to the VRM T-pose")
        return np.eye(3)
    return Rotation.from_rotvec(axis / sine * np.arctan2(sine, a @ b)).as_matrix()


def rest_frame(bone, joints):
    """Turns the SMPL-X rest bone onto the VRM T-pose bone.

    Both rest poses stand upright, facing +Z with palms down, so only the bones'
    directions differ. The torso needs no change.
    """
    if bone in ("spine", "chest", "neck", "head"):
        return np.eye(3)
    joint = BONES[bone]
    if bone.endswith("Hand"):
        child = BONES[bone.replace("Hand", "MiddleProximal")]
    elif bone.endswith("Distal"):  # no joint at the fingertip: go on straight
        joint, child = PARENTS[joint], joint
    else:
        child = next(i for i, p in enumerate(PARENTS) if p == joint)
    return swing(joints[child] - joints[joint], retarget.rest_direction(bone))


def convert(motion, fps, joints, hand_means, mirrored=False, first=None, last=None):
    """-> (clip frames, in, out). `hand_means` is None for flat_hand_mean=True data."""
    motion = motion.copy()
    if hand_means is not None:
        for side, start in FIRST_HAND.items():
            motion[:, start : start + 15] += hand_means[side]
    # The root is dropped: v1 has no hips, and it often holds a camera rotation.
    motion[:, 0] = 0
    local = Rotation.from_rotvec(motion.reshape(-1, 3)).as_matrix().reshape(-1, JOINTS, 3, 3)
    world, height = [], []
    for joint, parent in enumerate(PARENTS):
        if parent < 0:
            world.append(local[:, 0])
            height.append(np.zeros(len(motion)))
        else:
            world.append(world[parent] @ local[:, joint])
            height.append(height[parent] + (world[parent] @ (joints[joint] - joints[parent]))[:, 1])

    bones = {b: world[j] @ rest_frame(b, joints).T for b, j in BONES.items()}
    out = retarget.to_local(bones)
    if mirrored:
        out = retarget.mirror(out)
    rise = {s: height[w] - np.percentile(height[w], 5) for s, w in WRIST.items()}
    return retarget.cut(out, np.arange(len(motion)) / fps, rise, first, last)


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("motion", type=Path)
    parser.add_argument("--gloss", required=True)
    parser.add_argument("--source", required=True, help="dataset name, as in data/LICENSES.md")
    parser.add_argument("--source-id", required=True)
    parser.add_argument("--fps", type=float, required=True, help="the motion's frame rate")
    parser.add_argument("--model", type=Path, required=True, help="SMPLX_NEUTRAL.npz")
    parser.add_argument(
        "--flat-hand-mean",
        action=argparse.BooleanOptionalAction,
        required=True,
        help="whether zero hand rotations mean a flat hand (yes) or the model's mean pose (no)",
    )
    parser.add_argument("--mirror", action="store_true", help="for a left-handed signer")
    parser.add_argument("--in", dest="first", type=int, help="override: first 30 fps frame of the sign")
    parser.add_argument("--out", dest="last", type=int, help="override: last 30 fps frame of the sign")
    parser.add_argument("--force", action="store_true", help="also overwrite a reviewed clip")
    args = parser.parse_args()

    try:
        joints, means = load_model(args.model)
        frames, first, last = convert(
            load_motion(args.motion),
            args.fps,
            joints,
            None if args.flat_hand_mean else means,
            args.mirror,
            args.first,
            args.last,
        )
    except ConversionError as err:
        parser.exit(1, f"FAILED {args.gloss}: {err}\n")
    notes = retarget.MIRRORED_NOTE if args.mirror else ""
    if not retarget.write_clip(
        args.gloss, frames, first, last, args.source, args.source_id, notes, args.force
    ):
        parser.exit(1, f"kept {args.gloss}: it has a signer's review (--force overwrites it)\n")
    retarget.write_index()
    print(f"wrote {args.gloss}: {len(frames)} frames, in {first}, out {last}")


if __name__ == "__main__":
    main()
