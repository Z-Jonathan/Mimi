"""Rebuilds the animation of 3D-LEX signs whose animation files hold no motion.

The raw recordings still exist: 53 body markers (Vicon) and the joint angles from
both gloves. Other signs from the same signer and session have raw recordings *and*
finished animation, so the relation between the two is learned from those:

- Torso, head and arm bones: a rigid fit of each bone's markers, times a fixed
  rotation. A linear correction then handles skin markers sliding as the arm turns.
- Fingers: a linear map from the glove's joint angles.

Check the accuracy on signs left out of the fit (fetch_3dlex_raw.py gets the data):

    uv run rebuild_3dlex.py
"""

import csv
import functools
import zipfile
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation, Slerp

import glb
from retarget import ConversionError

DATA = Path(__file__).resolve().parent.parent / "data" / "raw" / "3dlex"
RAW = DATA / "raw"
ANIMATIONS = DATA / "ASL_ANIM_GLB.zip"

PERFORMER = "04"  # signed HELLO, NAME and ME, and all of the references
REFERENCES = [
    "down", "heaven", "monkey", "count", "misunderstand", "save", "fruit",
    "home", "hockey", "idea", "north", "bright", "center", "tennis",
]  # fmt: skip

MARKER_RATE = 125  # Hz. Markers and gloves start recording together.
GLOVE_RATE = 120
ANIMATION_RATE = 24
MAX_GAP = 25  # marker samples (0.2 s) that may be bridged when a marker is hidden
RIDGE_ARMS, RIDGE_FINGERS = 1.0, 0.05
# Markers are Z up. The animation is Y up.
AXES = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)

WAIST = ["LFWT", "MFWT", "RFWT", "LBWT", "MBWT", "RBWT"]
MARKERS = {
    "Hips": WAIST,
    "Spine2": ["C7", "T10", "CLAV", "STRN"],
    "Head": ["ARIEL", "LFHD", "LBHD", "RFHD", "RBHD"],
}
for _side in ("Left", "Right"):
    _s = _side[0]
    MARKERS |= {
        f"{_side}Shoulder": ["C7", "CLAV", f"{_s}FSH", f"{_s}BSH"],
        f"{_side}Arm": [f"{_s}{m}" for m in ("FSH", "BSH", "UPA", "ELB", "IEL")],
        f"{_side}ForeArm": [f"{_s}{m}" for m in ("ELB", "FRM", "IWR", "OWR")],
        f"{_side}Hand": [f"{_s}{m}" for m in ("IWR", "OWR", "IHAND", "OHAND")],
    }
BETWEEN = {"Spine1": ("Hips", "Spine2"), "Neck": ("Spine2", "Head")}
ARM = ["Shoulder", "Arm", "ForeArm", "Hand"]
FINGERS = [
    (f"{side}Hand{finger}{i}", f"{side}Hand{finger}{i - 1}" if i > 1 else f"{side}Hand", finger, i)
    for side in ("Left", "Right")
    for finger in ("Thumb", "Index", "Middle", "Ring", "Pinky")
    for i in (1, 2, 3)
]


def raw_files(sign):
    return [f"{sign}_V3D_MarkerData.csv", f"L_{PERFORMER}.csv", f"R_{PERFORMER}.csv"]


# --- Rotations, as (frames, 3, 3) arrays ------------------------------------


def between(a, b):
    """b as seen from a."""
    return np.swapaxes(a, -1, -2) @ b


def mean_rotation(rotations):
    u, _, v = np.linalg.svd(rotations.sum(axis=0))
    return u @ np.diag([1, 1, np.linalg.det(u @ v)]) @ v


def rotvec(rotations):
    return Rotation.from_matrix(rotations).as_rotvec()


def from_rotvec(vectors):
    return Rotation.from_rotvec(vectors).as_matrix()


def degrees_apart(a, b):
    return np.degrees(Rotation.from_matrix(between(a, b)).magnitude())


def ridge(x, y, strength):
    return np.linalg.solve(x.T @ x + strength * np.eye(x.shape[1]), x.T @ y)


# --- Reading ----------------------------------------------------------------


def read_markers(path):
    """{marker: (samples, 3)} in metres, Y up. NaN where a marker was hidden for long."""
    with path.open(newline="") as file:
        _, header, *rows = csv.reader(file)
    width = len(header)
    rows = [(row + [""] * width)[:width] for row in rows if any(row)]
    values = np.array([[float(x) if x.strip() else np.nan for x in row] for row in rows])
    out, index = {}, np.arange(len(values))
    for column, name in enumerate(header):
        if not name.endswith("<T-X>"):
            continue
        track = values[:, column : column + 3] / 1000
        seen = np.isfinite(track).all(axis=1) & track.any(axis=1)
        filled = np.full_like(track, np.nan)
        if seen.any():
            spots = np.flatnonzero(seen)
            after = np.searchsorted(spots, index).clip(0, len(spots) - 1)
            before = (np.searchsorted(spots, index, side="right") - 1).clip(0)
            inside = (index >= spots[0]) & (index <= spots[-1])
            bridge = inside & (spots[after] - spots[before] <= MAX_GAP + 1)
            for axis in range(3):
                filled[bridge, axis] = np.interp(index[bridge], spots, track[spots, axis])
        out[name.removesuffix("<T-X>")] = filled @ AXES.T
    return out


def read_glove(path):
    """(seconds from the start, {channel: degrees})."""
    with path.open(newline="") as file:
        header, *rows = csv.reader(file)
    header = [h.strip() for h in header]
    clock = header.index("Timecode(device)")  # HHMMSS, then a 3-digit frame number
    rows = [r for r in rows if len(r) >= len(header)]

    def seconds(code):
        code = code.strip().zfill(9)
        h, m, s, frame = int(code[:2]), int(code[2:4]), int(code[4:6]), int(code[6:])
        return h * 3600 + m * 60 + s + frame / GLOVE_RATE

    times = np.array([seconds(r[clock]) for r in rows])
    channels = {
        name: np.array([float(r[i]) for r in rows])
        for i, name in enumerate(header)
        if name.count("_") in (1, 2) and name[-2:] in ("_x", "_y", "_z")
    }
    return times - times[0], channels


class Recording:
    def __init__(self, sign):
        markers, left, right = (RAW / sign / name for name in raw_files(sign))
        if not markers.exists():
            raise ConversionError(f"no raw data for {sign}: run fetch_3dlex_raw.py")
        self.markers = read_markers(markers)
        self.gloves = {"Left": read_glove(left), "Right": read_glove(right)}

    def cluster(self, bone):
        return np.stack([self.markers[m] for m in MARKERS[bone]], axis=1)

    @property
    def duration(self):
        samples = (len(self.markers["C7"]) - 1) / MARKER_RATE
        return min(samples, *(times[-1] for times, _ in self.gloves.values()))

    def finger_features(self, bone, finger, joint, times):
        """The glove angles that drive one finger bone, plus their squares."""
        clock, channels = self.gloves["Left" if bone.startswith("Left") else "Right"]
        name = f"{finger.lower()}_0{joint}"
        angles = [channels[f"{name}_{a}"] for a in "xyz"]
        extra = [channels[f"{finger.lower()}_00_{a}"] for a in "xyz"] if joint == 1 and finger != "Thumb" else []
        at = np.radians([np.interp(times, clock, c) for c in angles + extra]).T
        return np.hstack([np.ones((len(at), 1)), at, at[:, :3] ** 2])


class Reference(Recording):
    """A recording that also has finished animation, which it is lined up with."""

    def __init__(self, sign, archive):
        super().__init__(sign)
        skeleton = glb.read_skeleton(archive.read(f"ANIM_GLB/{sign}.glb"))
        frames = len(skeleton.times) - 1  # the last frame is a calibration pose
        self.truth = {bone: r[:frames] for bone, r in skeleton.rotations.items()}
        self.bind = skeleton.bind
        clock = skeleton.times[:frames]

        tracks = {b: fit_cluster(template([self.cluster(b)]), self.cluster(b)) for b in ("LeftHand", "RightHand", "Head")}

        def mismatch(offset):
            total = 0
            for bone, track in tracks.items():
                moved = sample(track, clock * MARKER_RATE + offset)
                fixed = mean_rotation(between(moved, self.truth[bone]))
                total += degrees_apart(moved @ fixed, self.truth[bone]).mean()
            return total

        room = int(len(self.markers["C7"]) - clock[-1] * MARKER_RATE)
        self.times = clock + min(range(-10, max(room, 0) + 4), key=mismatch) / MARKER_RATE


# --- Marker clusters --------------------------------------------------------


def fit_cluster(shape, points):
    """Rotation of a marker cluster at each sample, NaN where under 3 are visible."""
    out = np.full((len(points), 3, 3), np.nan)
    visible = np.isfinite(points[:, :, 0])
    for pattern in np.unique(visible, axis=0):
        if pattern.sum() < 3:
            continue
        rows = (visible == pattern).all(axis=1)
        seen = points[rows][:, pattern]
        seen = seen - seen.mean(axis=1, keepdims=True)
        still = shape[pattern] - shape[pattern].mean(axis=0)
        u, _, v = np.linalg.svd(np.einsum("tki,kj->tij", seen, still))
        u[:, :, 2] *= np.sign(np.linalg.det(u @ v))[:, None]
        out[rows] = u @ v
    return out


def template(clusters):
    """The average shape of a marker cluster, over all recordings."""
    points = np.concatenate(clusters)
    points = points[np.isfinite(points[:, :, 0]).all(axis=1)][::5]
    if not len(points):
        raise ConversionError("some markers are never visible together")
    points = points - points.mean(axis=1, keepdims=True)
    shape = points[0]
    for _ in range(8):
        shape = np.einsum("tji,tkj->ki", fit_cluster(shape, points), points) / len(points)
    return shape


def sample(track, at):
    """A rotation track at fractional sample numbers, across any gaps."""
    known = np.flatnonzero(np.isfinite(track[:, 0, 0]))
    if len(known) < 2:
        raise ConversionError("too few visible markers")
    turn = Slerp(known, Rotation.from_matrix(track[known]))
    return turn(np.clip(at, known[0], known[-1])).as_matrix()


# --- The model --------------------------------------------------------------


class Model:
    def __init__(self, references):
        self.bind = references[0].bind
        truth = lambda bone: np.concatenate([r.truth[bone] for r in references])
        joined = lambda worlds, bone: np.concatenate([w[bone] for w in worlds])

        self.clusters = {}
        for bone in MARKERS:
            shape = template([r.cluster(bone) for r in references])
            tracks = [sample(fit_cluster(shape, r.cluster(bone)), r.times * MARKER_RATE) for r in references]
            self.clusters[bone] = shape, mean_rotation(between(np.concatenate(tracks), truth(bone)))

        self.blends = {}
        for bone, (low, high) in BETWEEN.items():
            whole, part = between(truth(low), truth(high)), between(truth(low), truth(bone))
            centre = mean_rotation(whole)
            swing = rotvec(centre.T @ whole)
            options = []
            for share in np.linspace(0, 1, 11):
                turned = from_rotvec(share * swing)
                rest = mean_rotation(between(turned, part))
                options.append((degrees_apart(turned @ rest, part).mean(), share, centre, rest))
            self.blends[bone] = min(options, key=lambda o: o[0])[1:]

        self.fingers = {}
        for bone, parent, finger, joint in FINGERS:
            local = between(truth(parent), truth(bone))
            centre = mean_rotation(local)
            x = np.concatenate([r.finger_features(bone, finger, joint, r.times) for r in references])
            self.fingers[bone] = centre, ridge(x, rotvec(centre.T @ local), RIDGE_FINGERS)

        rough = [self._rigid(r, r.times) for r in references]
        self.arm_centres, self.corrections = {}, {}
        for side in ("Left", "Right"):
            self.arm_centres[side] = [
                mean_rotation(between(joined(rough, a), joined(rough, b))) for a, b in self._arm_joints(side)
            ]
            x = np.concatenate([self._arm_features(w, side) for w in rough])
            for bone in (side + part for part in ARM):
                error = rotvec(between(joined(rough, bone), truth(bone)))
                self.corrections[bone] = ridge(x, error, RIDGE_ARMS)

    @staticmethod
    def _arm_joints(side):
        return [("Spine2", f"{side}Arm"), (f"{side}Arm", f"{side}ForeArm"), (f"{side}ForeArm", f"{side}Hand")]

    def _arm_features(self, world, side):
        joints = zip(self._arm_joints(side), self.arm_centres[side])
        turns = [(c.T @ between(world[a], world[b])).reshape(-1, 9) for (a, b), c in joints]
        return np.hstack([np.ones((len(turns[0]), 1)), *turns])

    def _rigid(self, recording, times):
        return {
            bone: sample(fit_cluster(shape, recording.cluster(bone)), times * MARKER_RATE) @ fixed
            for bone, (shape, fixed) in self.clusters.items()
        }

    def rotations(self, recording, times):
        """World rotations of every bone, like glb.Skeleton.rotations."""
        world = self._rigid(recording, times)
        fixed = {}
        for side in ("Left", "Right"):
            features = self._arm_features(world, side)
            for bone in (side + part for part in ARM):
                fixed[bone] = world[bone] @ from_rotvec(features @ self.corrections[bone])
        world |= fixed
        for bone, (share, centre, rest) in self.blends.items():
            low, high = BETWEEN[bone]
            swing = rotvec(centre.T @ between(world[low], world[high]))
            world[bone] = world[low] @ from_rotvec(share * swing) @ rest
        for bone, parent, finger, joint in FINGERS:
            centre, weights = self.fingers[bone]
            x = recording.finger_features(bone, finger, joint, times)
            world[bone] = world[parent] @ centre @ from_rotvec(x @ weights)
        return world


def load_references(signs=REFERENCES):
    with zipfile.ZipFile(ANIMATIONS) as archive:
        return [Reference(sign, archive) for sign in signs]


@functools.cache
def _model():
    return Model(load_references())


def rebuild(sign):
    """The sign as a glb.Skeleton, as if its animation had been exported."""
    recording, model = Recording(sign), _model()
    times = np.arange(int(recording.duration * ANIMATION_RATE) + 1) / ANIMATION_RATE
    at = times * MARKER_RATE

    def middle(names):
        track = np.nanmean([recording.markers[n] for n in names], axis=0)
        return np.stack([np.interp(at, np.arange(len(track)), track[:, i]) for i in range(3)], axis=1)

    positions = {
        "Hips": middle(WAIST),
        "LeftHand": middle(["LIWR", "LOWR"]),
        "RightHand": middle(["RIWR", "ROWR"]),
    }
    return glb.Skeleton(times, model.rotations(recording, times), positions, model.bind)


def _held_out_errors(sign):
    references = dict(zip(REFERENCES, load_references()))
    held_out = references.pop(sign)
    guess = Model(list(references.values())).rotations(held_out, held_out.times)
    truth = held_out.truth
    errors = {b: degrees_apart(guess[b], truth[b]).mean() for b in [*MARKERS, *BETWEEN]}
    fingers = [
        degrees_apart(between(guess[p], guess[b]), between(truth[p], truth[b])).mean()
        for b, p, _, _ in FINGERS
    ]
    return errors | {"Fingers": np.mean(fingers)}


def main():
    with ProcessPoolExecutor(4) as pool:
        results = list(pool.map(_held_out_errors, REFERENCES))
    print(f"Error in degrees on signs left out of the fit ({len(REFERENCES)} signs)")
    for bone in results[0]:
        errors = [r[bone] for r in results]
        worst = int(np.argmax(errors))
        print(f"  {bone:14} mean {np.mean(errors):4.1f}   worst {errors[worst]:4.1f} ({REFERENCES[worst]})")


if __name__ == "__main__":
    main()
