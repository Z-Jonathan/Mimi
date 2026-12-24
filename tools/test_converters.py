"""Run from tools/: uv run python -m unittest"""

import json
import pickle
import struct
import tempfile
import unittest
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation

import glb
import import_3dlex
import import_smplx
import rebuild_3dlex
import retarget


def angle(quat_a, quat_b):
    return np.degrees((Rotation.from_quat(quat_a).inv() * Rotation.from_quat(quat_b)).magnitude())


class Retarget(unittest.TestCase):
    def test_resamples_to_30_fps(self):
        times = np.arange(25) / 24  # one second at 24 fps, turning 90 degrees
        rot = Rotation.from_euler("z", times[:, None] * 90, degrees=True)
        frames = retarget.to_frames(retarget.resample({"head": rot}, times))
        self.assertEqual(len(frames), 31)
        want = Rotation.from_euler("z", 45, degrees=True).as_quat()
        self.assertLess(angle(frames[15]["head"], want), 0.01)

    def test_mirror_swaps_sides_and_is_its_own_inverse(self):
        down = {"leftUpperArm": Rotation.from_euler("z", [[-70]], degrees=True)}
        mirrored = retarget.mirror(down)
        self.assertEqual(list(mirrored), ["rightUpperArm"])
        self.assertAlmostEqual(mirrored["rightUpperArm"].as_euler("xyz", degrees=True)[0, 2], 70)
        back = retarget.mirror(mirrored)["leftUpperArm"]
        np.testing.assert_allclose(back.as_quat(), down["leftUpperArm"].as_quat())

    def test_curl_moves_only_the_named_fingers(self):
        bend = {"Index": 40, "Middle": 0, "Ring": 80, "Little": 50}
        local = {
            f"{side}{finger}{segment}": Rotation.from_euler("z", [[degrees]], degrees=True)
            for side in ("left", "right")
            for finger, degrees in bend.items()
            for segment in ("Proximal", "Intermediate", "Distal")
        }
        degrees = lambda rot: rot.as_euler("xyz", degrees=True)[0, 2]
        for bone, rot in retarget.curl(local, ["rightMiddle", "rightLittle"]).items():
            want = degrees(local[bone])
            if bone.startswith("rightMiddle"):
                want = 60
            elif bone.startswith("rightLittle"):
                want = 65
            self.assertAlmostEqual(degrees(rot), want)
        with self.assertRaises(retarget.ConversionError):
            retarget.curl(local, ["rightIndex"])

    def test_every_finger_hangs_off_the_hand(self):
        self.assertEqual(retarget.PARENT["leftIndexProximal"], "leftHand")
        self.assertEqual(retarget.PARENT["leftIndexDistal"], "leftIndexIntermediate")
        self.assertEqual(retarget.PARENT["rightThumbProximal"], "rightThumbMetacarpal")
        self.assertEqual(len(retarget.PARENT), 4 + 2 * (4 + 15))

    def test_sign_span_and_dominant_hand(self):
        up = np.concatenate([np.zeros(10), np.linspace(0, 0.4, 5), np.full(20, 0.4), np.zeros(10)])
        rise = {"left": up, "right": np.zeros(45)}
        self.assertEqual(retarget.sign_span(rise), (13, 34))
        self.assertEqual(retarget.dominant_hand(rise), "left")
        self.assertIsNone(retarget.dominant_hand({"left": up, "right": up}))
        with self.assertRaises(retarget.ConversionError):
            retarget.sign_span({"left": np.zeros(9), "right": np.zeros(9)})

    def test_keeps_a_signers_review(self):
        with tempfile.TemporaryDirectory() as folder:
            original, retarget.CLIPS = retarget.CLIPS, Path(folder)
            self.addCleanup(setattr, retarget, "CLIPS", original)
            args = ("X", [{"head": [0, 0, 0, 1]}], 0, 0, "test", "x")
            self.assertTrue(retarget.write_clip(*args))
            path = Path(folder) / "X.json"
            clip = json.loads(path.read_text())
            self.assertIs(clip["reviewed"], False)
            generated = " ".join(retarget.CONVERTER_NOTES)
            path.write_text(json.dumps(clip | {"reviewNotes": generated}))
            self.assertTrue(retarget.write_clip(*args))
            path.write_text(json.dumps(clip | {"reviewNotes": f"{generated} wrong handshape"}))
            self.assertFalse(retarget.write_clip(*args))
            self.assertTrue(retarget.write_clip(*args, force=True))


class ThreeDLex(unittest.TestCase):
    def bind(self):
        """The upright torso of the real bind pose: Z up, facing -Y."""
        upright = import_3dlex.BIND_TO_VRM.T
        return {name: upright for name in ("Hips", "Spine1", "Spine2", "Neck", "Head")}

    def test_t_pose_becomes_identity(self):
        world = {b: import_3dlex.rest_frame(b, self.bind())[None] for b in import_3dlex.BONES}
        out = {b: r @ import_3dlex.rest_frame(b, self.bind()).T for b, r in world.items()}
        for bone, rot in retarget.to_local(out).items():
            self.assertLess(np.degrees(rot.magnitude()[0]), 1e-4, bone)

    def test_rest_frames_are_rotations(self):
        for bone in import_3dlex.BONES:
            frame = import_3dlex.rest_frame(bone, self.bind())
            np.testing.assert_allclose(frame @ frame.T, np.eye(3), atol=1e-9)
            self.assertAlmostEqual(np.linalg.det(frame), 1)

    def test_heading_turns_the_signer_to_face_forward(self):
        hips = Rotation.from_euler("y", 170, degrees=True).as_matrix()
        turn = import_3dlex.heading({"Hips": np.tile(hips, (3, 1, 1))}, self.bind())
        np.testing.assert_allclose(turn @ hips, np.eye(3), atol=1e-9)

    def test_rejects_a_file_with_no_animation(self):
        doc = json.dumps({"asset": {}, "nodes": []}).encode()
        data = b"glTF" + struct.pack("<IIII", 2, 0, len(doc), 0x4E4F534A) + doc
        with self.assertRaisesRegex(glb.GlbError, "found 0"):
            glb.read_skeleton(data)


class Rebuild(unittest.TestCase):
    def test_marker_cluster_rotation_survives_a_hidden_marker(self):
        shape = np.array([[0, 0, 0], [0.1, 0, 0], [0, 0.1, 0], [0, 0, 0.1]])
        turns = Rotation.from_euler("y", [[0], [40], [80]], degrees=True).as_matrix()
        points = np.einsum("tij,kj->tki", turns, shape) + [1, 2, 3]
        points[1, 3] = np.nan
        points[2, :2] = np.nan  # two left: not enough
        found = rebuild_3dlex.fit_cluster(shape, points)
        np.testing.assert_allclose(found[:2], turns[:2], atol=1e-9)
        self.assertTrue(np.isnan(found[2]).all())

    def test_reads_markers_and_bridges_only_short_gaps(self):
        rows = [f"{i},{i * 1000},0,2000," for i in range(100)]
        for i in [10, 11, *range(40, 80)]:
            rows[i] = f"{i},,,,"
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "m.csv"
            path.write_text("\n".join(["name", "Frame,A<T-X>,A<T-Y>,A<T-Z>,", *rows]))
            track = rebuild_3dlex.read_markers(path)["A"]
        np.testing.assert_allclose(track[10], [10, 2, 0])  # Z up became Y up
        self.assertTrue(np.isnan(track[60]).all())
        self.assertTrue(np.isfinite(track[80]).all())

    def test_reads_the_glove_clock(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "g.csv"
            path.write_text("Timecode(device), Timer(device),index_01_z\n45959060,1,5\n50000000,2,7\n")
            times, channels = rebuild_3dlex.read_glove(path)
        np.testing.assert_allclose(times, [0, 0.5])
        np.testing.assert_allclose(channels["index_01_z"], [5, 7])


class SmplX(unittest.TestCase):
    """Uses a made-up skeleton, because the real model can't be redistributed."""

    def setUp(self):
        self.joints = np.zeros((import_smplx.JOINTS, 3))
        for joint, parent in enumerate(import_smplx.PARENTS):
            if parent < 0:
                continue
            step = np.array([0, 0.1, 0.0])
            bone = next((b for b, j in import_smplx.BONES.items() if j == parent), "")
            if bone.startswith(("left", "right")):  # arms droop a little, as in SMPL-X
                step = 0.2 * retarget.rest_direction(bone) + [0, -0.03, 0]
            self.joints[joint] = self.joints[parent] + step

    def convert(self, motion, **options):
        return import_smplx.convert(motion, 30, self.joints, None, first=0, last=1, **options)[0]

    def test_joint_order(self):
        self.assertEqual(import_smplx.BONES["leftIndexProximal"], 22)
        self.assertEqual(import_smplx.BONES["leftLittleProximal"], 28)
        self.assertEqual(import_smplx.BONES["rightThumbDistal"], 51)

    def test_a_raised_arm_points_the_same_way_on_the_avatar(self):
        motion = np.zeros((2, import_smplx.JOINTS, 3))
        motion[:, 18] = [0, -np.pi / 2, 0]  # left elbow
        pose = self.convert(motion)[0]
        source = Rotation.from_rotvec(motion[0, 18]).apply(self.joints[20] - self.joints[18])
        world = Rotation.identity()
        for bone in ("spine", "chest", "leftShoulder", "leftUpperArm", "leftLowerArm"):
            world = world * Rotation.from_quat(pose[bone])
        np.testing.assert_allclose(
            world.apply([1, 0, 0]), source / np.linalg.norm(source), atol=1e-4
        )

    def test_curled_fingers_curl(self):
        motion = np.zeros((2, import_smplx.JOINTS, 3))
        motion[:, 23] = [0, 0, -1.0]  # left index, middle joint, toward the palm
        flat, curled = self.convert(motion * 0)[0], self.convert(motion)[0]
        moved = angle(flat["leftIndexIntermediate"], curled["leftIndexIntermediate"])
        self.assertAlmostEqual(moved, np.degrees(1.0), delta=0.05)
        self.assertLess(angle(flat["leftIndexDistal"], curled["leftIndexDistal"]), 0.05)

    def test_the_mean_hand_pose_is_added_only_when_needed(self):
        motion = np.zeros((2, import_smplx.JOINTS, 3))
        mean = np.zeros((15, 3))
        mean[1] = [0, 0, -0.5]
        means = {"left": mean, "right": np.zeros((15, 3))}
        with_mean = import_smplx.convert(motion, 30, self.joints, means, first=0, last=1)[0]
        same = motion.copy()
        same[:, 23] = mean[1]
        self.assertEqual(with_mean, self.convert(same))

    def test_the_root_rotation_is_ignored(self):
        motion = np.zeros((2, import_smplx.JOINTS, 3))
        turned = motion.copy()
        turned[:, 0] = [np.pi, 0, 0]
        self.assertEqual(self.convert(motion), self.convert(turned))

    def test_loads_signavatars_pickles_but_refuses_code(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "m.pkl"
            path.write_bytes(pickle.dumps({"smplx": np.zeros((4, 182), np.float32)}))
            self.assertEqual(import_smplx.load_motion(path).shape, (4, 52, 3))
            path.write_bytes(pickle.dumps({"smplx": print}))
            with self.assertRaises(pickle.UnpicklingError):
                import_smplx.load_motion(path)


if __name__ == "__main__":
    unittest.main()
