"""Converts 3D-LEX signs to dictionary clips: public/clips/<GLOSS>.json.

Which signs to import, and any per-sign choices, are listed in signs_3dlex.json.
Needs data/raw/3dlex/ASL_ANIM_GLB.zip (see data/LICENSES.md for the source).
Signs marked "rebuild" have no motion in that archive: rebuild_3dlex.py recovers it
from the raw recordings, which fetch_3dlex_raw.py downloads.

    uv run import_3dlex.py [--force] [GLOSS ...]
"""

import argparse
import json
import sys
import zipfile
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation

import glb
import rebuild_3dlex
import retarget
from retarget import ConversionError

HERE = Path(__file__).resolve().parent
ARCHIVE = HERE.parent / "data" / "raw" / "3dlex" / "ASL_ANIM_GLB.zip"
SIGNS = HERE / "signs_3dlex.json"

# VRM bone -> 3D-LEX bone. Spine and Spine1 fold into `spine`, because VRM's
# upperChest is optional and `chest` has to carry the top of the rib cage.
BONES = {"spine": "Spine1", "chest": "Spine2", "neck": "Neck", "head": "Head"}
for _side, _their in (("left", "Left"), ("right", "Right")):
    BONES |= {
        f"{_side}Shoulder": f"{_their}Shoulder",
        f"{_side}UpperArm": f"{_their}Arm",
        f"{_side}LowerArm": f"{_their}ForeArm",
        f"{_side}Hand": f"{_their}Hand",
    }
    for _i, _bone in enumerate(retarget.FINGER_BONES):
        _finger = ["Thumb", "Index", "Middle", "Ring", "Pinky"][_i // 3]
        BONES[f"{_side}{_bone}"] = f"{_their}Hand{_finger}{_i % 3 + 1}"

TORSO = {"spine", "chest", "neck", "head"}
# The skin's bind pose is Z up, facing -Y. VRM is Y up, facing +Z.
BIND_TO_VRM = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)

JUMP = 0.25  # metres per source frame: no hand moves this fast (6 m/s)


def rest_frame(bone, bind):
    """The 3D-LEX bone's world rotation when the body stands in the VRM T-pose.

    The bind pose has arms down and fingers curled, so arm and hand bones can't
    be aligned to it. Their axes are regular instead: Y runs along the bone and
    Z faces the palm side, which points down in the T-pose. The bind pose's torso
    is a plain upright stance, so the torso uses that.
    """
    if bone in TORSO:
        return BIND_TO_VRM @ bind[BONES[bone]]
    y = retarget.rest_direction(bone)
    z = np.array([0.0, -1.0, 0.0])
    return np.column_stack([np.cross(y, z), y, z])


def heading(rotations, bind):
    """The turn about Y that makes the signer's hips face +Z, on average."""
    forward = (rotations["Hips"] @ (BIND_TO_VRM @ bind["Hips"]).T)[:, :, 2].mean(axis=0)
    return Rotation.from_euler("y", -np.arctan2(forward[0], forward[2])).as_matrix()


def cut_calibration(skeleton):
    """How many frames to keep: recordings end by snapping to a calibration pose."""
    keep = len(skeleton.times)
    for hand in ("LeftHand", "RightHand"):
        steps = np.linalg.norm(
            np.diff(skeleton.positions[hand] - skeleton.positions["Hips"], axis=0), axis=1
        )
        jumps = np.flatnonzero(steps > JUMP)
        if len(jumps):
            keep = min(keep, jumps[0] + 1)
    if keep < 0.8 * len(skeleton.times):
        raise ConversionError(f"the hands jump at source frame {keep}: broken tracking")
    return keep


def wrist_rise(skeleton):
    """Each wrist's height above where it rests, in metres: {side: (frames,)}."""
    rise = {}
    for side in ("Left", "Right"):
        height = (skeleton.positions[f"{side}Hand"] - skeleton.positions["Hips"])[:, 1]
        rise[side.lower()] = height - np.percentile(height, 5)
    return rise


def convert(skeleton, mirrored, curl=()):
    """glb.Skeleton -> (clip frames, in, out, dominant hand in the recording).

    `curl` names the clip's fingers that were recorded too straight (see retarget.curl).
    """
    keep = cut_calibration(skeleton)
    skeleton.times = skeleton.times[:keep]
    for table in (skeleton.rotations, skeleton.positions):
        for name in table:
            table[name] = table[name][:keep]

    turn = heading(skeleton.rotations, skeleton.bind)
    world = {
        bone: turn @ skeleton.rotations[theirs] @ rest_frame(bone, skeleton.bind).T
        for bone, theirs in BONES.items()
    }
    local = retarget.to_local(world)
    if mirrored:
        local = retarget.mirror(local)
    local = retarget.curl(local, curl)

    rise = wrist_rise(skeleton)
    frames, first, last = retarget.cut(local, skeleton.times, rise)
    return frames, first, last, retarget.dominant_hand(rise)


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("glosses", nargs="*", metavar="GLOSS", help="default: all in signs_3dlex.json")
    parser.add_argument("--force", action="store_true", help="also overwrite reviewed clips")
    args = parser.parse_args()
    signs = json.loads(SIGNS.read_text())
    unknown = [g for g in args.glosses if g not in signs]
    if unknown:
        parser.error(f"not in {SIGNS.name}: {', '.join(unknown)}")

    failed = False
    with zipfile.ZipFile(ARCHIVE) as archive:
        for gloss in args.glosses or signs:
            entry = signs[gloss]
            mirrored, rebuilt = entry.get("mirror", False), entry.get("rebuild", False)
            curl = entry.get("curl", [])
            try:
                if rebuilt:
                    skeleton = rebuild_3dlex.rebuild(entry["file"])
                else:
                    skeleton = glb.read_skeleton(archive.read(f"ANIM_GLB/{entry['file']}.glb"))
                frames, first, last, hand = convert(skeleton, mirrored, curl)
                if hand is None and "mirror" not in entry:
                    raise ConversionError('two-handed: watch it, then set "mirror" to true or false')
                if hand is not None and mirrored != (hand == "left"):
                    raise ConversionError(f"signed {hand}-handed, but mirror is {mirrored}")
            except (ConversionError, glb.GlbError, KeyError) as err:
                print(f"FAILED {gloss}: {err}", file=sys.stderr)
                failed = True
                continue
            notes = " ".join(
                [retarget.REBUILT_NOTE] * rebuilt
                + [retarget.MIRRORED_NOTE] * mirrored
                + [note for finger, note in retarget.CURLED_NOTES.items() if any(c.endswith(finger) for c in curl)]
            )
            written = retarget.write_clip(
                gloss, frames, first, last, "3D-LEX", entry["file"], notes, args.force
            )
            print(
                f"wrote {gloss}: {len(frames)} frames, in {first}, out {last}"
                if written
                else f"kept {gloss}: it has a signer's review (--force overwrites it)"
            )
    retarget.write_index()
    sys.exit(failed)


if __name__ == "__main__":
    main()
