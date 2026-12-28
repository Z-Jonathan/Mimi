#!/usr/bin/env python3
"""Exports the letter classifier of American-Sign-Language-Detection to JSON.

Writes src/recognize/letterModel.json (the weights) and
src/recognize/letterSamples.json (what their own code and model answer on sample
input, for the tests of our TypeScript port).

Get their repo first (it stays out of git):
    git clone https://github.com/AkramOM606/American-Sign-Language-Detection data/raw/asl-detection
    git -C data/raw/asl-detection checkout b85cfab0aa8b3c2d52a1deac32513840095dd06f

It needs two packages that the other tools don't, so they aren't in pyproject.toml.
Run in tools/: uv run --with h5py --with ai-edge-litert export_letter_model.py
"""

import ast
import copy
import io
import itertools
import json
import zipfile
from pathlib import Path
from types import SimpleNamespace

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
REPO = ROOT / "data" / "raw" / "asl-detection"
MODEL = REPO / "model" / "keypoint_classifier"
OUTPUT = ROOT / "src" / "recognize"

SOURCE = "https://github.com/AkramOM606/American-Sign-Language-Detection (commit b85cfab)"
SIZES = [42, 128, 64, 32, 26]
EPSILON = 0.001  # of their BatchNormalization layer, from the model's config.json
SAMPLES_PER_LETTER = 3


def layers():
    """The dense layers as (weights, bias), with weights[output][input]."""
    import h5py

    with zipfile.ZipFile(MODEL / "keypoint_classifier.keras") as archive:
        file = h5py.File(io.BytesIO(archive.read("model.weights.h5")))

    def variables(name):
        group = file[f"layers\\{name}"]["vars"]  # saved on Windows
        return [group[str(i)][()].astype(float) for i in range(len(group))]

    dense = [variables(name) for name in ("dense", "dense_1", "dense_2", "dense_3")]
    if [dense[0][0].shape[0], *(w.shape[1] for w, _ in dense)] != SIZES:
        raise SystemExit("the model doesn't have the expected layers")
    result = [(w.T, b) for w, b in dense]

    # Their first layer normalizes the input: x -> (x - mean) * scale + beta.
    # Fold it into the first dense layer, so that only dense layers are left.
    gamma, beta, mean, variance = variables("batch_normalization")
    scale = gamma / np.sqrt(variance + EPSILON)
    weights, bias = result[0]
    result[0] = (weights * scale, bias + weights @ (beta - mean * scale))
    return result


def labels():
    return (MODEL / "keypoint_classifier_label.csv").read_text("utf-8-sig").split()


def read_rows():
    """Their landmark data: letter numbers and prepared landmarks."""
    numbers, inputs = [], []
    for line, text in enumerate((MODEL / "keypoint.csv").read_text().splitlines(), 1):
        row = text.split(",")
        if len(row) != 1 + SIZES[0]:
            print(f"skipped row {line}: it has {len(row)} columns, not {1 + SIZES[0]}")
            continue
        numbers.append(int(row[0]))
        inputs.append([float(v) for v in row[1:]])
    return np.array(numbers), np.array(inputs, np.float32)


def their_model():
    """Runs their .tflite file, the one their app uses."""
    from ai_edge_litert.interpreter import Interpreter

    interpreter = Interpreter(str(MODEL / "keypoint_classifier.tflite"))
    interpreter.allocate_tensors()
    first, last = interpreter.get_input_details()[0]["index"], interpreter.get_output_details()[0]["index"]

    def run(row):
        interpreter.set_tensor(first, row[None])
        interpreter.invoke()
        return interpreter.get_tensor(last)[0].astype(float)

    return run


def their_preparation():
    """Their two landmark functions, taken out of app.py, which can't be imported without OpenCV."""
    wanted = {"calc_landmark_list", "pre_process_landmark"}
    tree = ast.parse((REPO / "app.py").read_text("utf-8"))
    tree.body = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in wanted]
    names = {"copy": copy, "itertools": itertools}
    exec(compile(tree, "app.py", "exec"), names)

    def run(points, width, height):
        image = SimpleNamespace(shape=(height, width, 3))
        hand = SimpleNamespace(landmark=[SimpleNamespace(x=x, y=y) for x, y in points])
        return names["pre_process_landmark"](names["calc_landmark_list"](image, hand))

    return run


def rounded(values, digits):
    if isinstance(values, np.ndarray):
        values = values.tolist()
    if isinstance(values, list):
        return [rounded(v, digits) for v in values]
    return float(f"{values:.{digits}g}")


def write(name, data):
    path = OUTPUT / name
    path.write_text(json.dumps(data, separators=(",", ":")) + "\n")
    print(f"wrote {path.relative_to(ROOT)} ({path.stat().st_size // 1024} KB)")


def main():
    notice = {"source": SOURCE, "license": (REPO / "LICENSE.md").read_text().strip()}
    letters = labels()
    write(
        "letterModel.json",
        {
            **notice,
            "changes": "Weights converted to JSON, with the input normalization folded into the first layer.",
            "labels": letters,
            "layers": [{"weights": rounded(w, 7), "bias": rounded(b, 7)} for w, b in layers()],
        },
    )

    numbers, inputs = read_rows()
    model = their_model()
    rows = []
    for number, letter in enumerate(letters):
        of_letter = np.flatnonzero(numbers == number)
        for i in np.linspace(0, len(of_letter) - 1, SAMPLES_PER_LETTER).astype(int):
            row = inputs[of_letter[i]]
            rows.append({"label": letter, "input": rounded(row, 7), "output": rounded(model(row), 5)})

    prepare = their_preparation()
    random = np.random.default_rng(12)
    hands = []
    for width, height in ((1280, 720), (640, 480), (480, 640)):
        # Some points fall outside the image, as MediaPipe's can.
        points = rounded(random.uniform(-0.1, 1.1, (21, 2)), 5)
        hands.append({"width": width, "height": height, "points": points, "prepared": prepare(points, width, height)})
    write("letterSamples.json", {**notice, "rows": rows, "hands": hands})


if __name__ == "__main__":
    main()
