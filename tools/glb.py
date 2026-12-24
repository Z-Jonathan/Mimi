"""Reads the animated skeleton out of a GLB file (3D-LEX's animation export)."""

import json
import struct
from dataclasses import dataclass

import numpy as np
from scipy.spatial.transform import Rotation

WIDTH = {"SCALAR": 1, "VEC3": 3, "VEC4": 4, "MAT4": 16}
FLOAT = 5126


class GlbError(ValueError):
    pass


@dataclass
class Skeleton:
    times: np.ndarray  # seconds
    rotations: dict  # bone -> (frames, 3, 3), world
    positions: dict  # bone -> (frames, 3), world
    bind: dict  # bone -> (3, 3), world rotation in the skin's bind pose


def read_skeleton(data):
    if data[:4] != b"glTF":
        raise GlbError("not a GLB file")
    size = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20 : 20 + size])
    binary = data[20 + size + 8 :]

    def accessor(index):
        a = doc["accessors"][index]
        view = doc["bufferViews"][a["bufferView"]]
        width = WIDTH[a["type"]]
        if a["componentType"] != FLOAT or view.get("byteStride", 4 * width) != 4 * width:
            raise GlbError("only tightly packed float data is supported")
        start = view.get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.frombuffer(binary, "<f4", a["count"] * width, start).reshape(-1, width).astype(float)

    animations = doc.get("animations", [])
    if len(animations) != 1:
        raise GlbError(f"expected one animation, found {len(animations)}")
    samplers = animations[0]["samplers"]
    tracks, times = {}, None
    for channel in animations[0]["channels"]:
        sampler = samplers[channel["sampler"]]
        t = accessor(sampler["input"])[:, 0]
        if sampler.get("interpolation", "LINEAR") != "LINEAR":
            raise GlbError("only linear animation is supported")
        if times is not None and not np.array_equal(t, times):
            raise GlbError("the channels don't share one set of key times")
        times = t
        tracks[channel["target"]["node"], channel["target"]["path"]] = accessor(sampler["output"])

    nodes = doc["nodes"]
    rotations, positions = {}, {}

    def track(index, path, default):
        fixed = np.array(nodes[index].get(path, default), float)
        return tracks.get((index, path), np.tile(fixed, (len(times), 1)))

    def visit(index, parent_rot, parent_pos):
        rot = parent_rot @ Rotation.from_quat(track(index, "rotation", [0, 0, 0, 1])).as_matrix()
        pos = parent_pos + np.einsum("tij,tj->ti", parent_rot, track(index, "translation", [0, 0, 0]))
        name = nodes[index].get("name", str(index))
        rotations[name], positions[name] = rot, pos
        for child in nodes[index].get("children", []):
            visit(child, rot, pos)

    for root in doc["scenes"][doc.get("scene", 0)]["nodes"]:
        visit(root, np.tile(np.eye(3), (len(times), 1, 1)), np.zeros((len(times), 3)))

    skin = doc["skins"][0]
    bind = {}
    for joint, inverse in zip(skin["joints"], accessor(skin["inverseBindMatrices"])):
        matrix = np.linalg.inv(inverse.reshape(4, 4).T)[:3, :3]
        bind[nodes[joint]["name"]] = matrix / np.linalg.norm(matrix, axis=0)
    return Skeleton(times, rotations, positions, bind)
