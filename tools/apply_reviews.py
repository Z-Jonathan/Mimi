"""Writes a signer's reviews, exported from the review page, back into the clips.

    uv run apply_reviews.py REVIEW.json [...]

A pass sets `reviewed: true`. A fail leaves it false and records the signer's notes.
Either way the clip says who reviewed it and when. A review is refused if the clip's
motion has changed since the signer saw it.

Sentence reviews judge joins and facial grammar, not single signs, so they never mark
a clip as reviewed. They are kept in data/sentence_reviews.json.
"""

import argparse
import hashlib
import json
import struct
import sys
from datetime import date
from pathlib import Path

import retarget

SENTENCES = Path(__file__).resolve().parent.parent / "data" / "sentence_reviews.json"


class ReviewError(Exception):
    pass


def fingerprint(clip):
    """The same hash as src/review/fingerprint.ts, which describes it. Change both together."""
    names, numbers = [], [clip["in"], clip["out"]]
    for frame in [*clip["frames"], *clip.get("face", [])]:
        names.append("#")
        for name, value in sorted(frame.items()):
            names.append(name)
            numbers.extend(value if isinstance(value, list) else [value])
    data = "\n".join(names).encode() + b"\0" + struct.pack(f"<{len(numbers)}d", *numbers)
    return hashlib.sha256(data).hexdigest()


def check_file(review):
    """Raises ReviewError unless the whole file is well formed. Nothing is written before this."""
    if not isinstance(review, dict) or review.get("format") != "mimi-review" or review.get("version") != 1:
        raise ReviewError("not a review file from the review page")
    if not isinstance(review.get("reviewer"), str) or not review["reviewer"].strip():
        raise ReviewError("it doesn't say who the reviewer is")
    if review.get("fluentSigner") is not True:
        raise ReviewError("the reviewer didn't confirm being a fluent signer")
    for table, key in (("clips", "gloss"), ("sentences", "notation")):
        entries = review.get(table)
        if not isinstance(entries, list) or not all(isinstance(e, dict) for e in entries):
            raise ReviewError(f'"{table}" must be a list of reviews')
        for entry in entries:
            if not all(isinstance(entry.get(k), str) for k in (key, "notes", "fingerprint", "reviewedOn")):
                raise ReviewError(f'a review in "{table}" is missing a field: {entry}')
            name = entry[key]
            if entry.get("result") not in ("pass", "fail"):
                raise ReviewError(f'{name}: "result" must be pass or fail')
            if entry["result"] == "fail" and not entry["notes"].strip():
                raise ReviewError(f"{name}: a fail needs notes")
            try:
                date.fromisoformat(entry["reviewedOn"])
            except ValueError:
                raise ReviewError(f'{name}: "reviewedOn" is not a date') from None


def apply_clip(entry, reviewer):
    """Writes one clip review. Returns a line that says what happened."""
    gloss = entry["gloss"]
    # Looked up, not built from the name, so a review file can't point outside the clips.
    path = {p.stem: p for p in retarget.CLIPS.glob("*.json")}.get(gloss)
    if path is None or gloss == "TEST-MOTION":
        raise ReviewError("there is no such sign or letter")
    clip = json.loads(path.read_text())
    if fingerprint(clip) != entry["fingerprint"]:
        raise ReviewError("the clip has changed since this review, so it needs a new one")
    before = f"{clip['reviewedBy']}'s review of {clip['reviewedOn']}" if clip["reviewedBy"] else None
    if before and clip["reviewedOn"] > entry["reviewedOn"]:
        raise ReviewError(f"{before} is newer")

    # The converters' own notes describe the motion, so they stay. An older signer's notes go.
    generated = [note for note in retarget.CONVERTER_NOTES if note in clip["reviewNotes"]]
    generated.sort(key=clip["reviewNotes"].index)
    clip["reviewed"] = entry["result"] == "pass"
    clip["reviewedBy"] = reviewer
    clip["reviewedOn"] = entry["reviewedOn"]
    clip["reviewNotes"] = " ".join([*generated, entry["notes"].strip()]).strip()
    path.write_text(json.dumps(clip, separators=(",", ":")) + "\n")
    return f"{entry['result']} {gloss}" + (f" (replaces {before})" if before else "")


def apply_sentences(entries, reviewer):
    """Adds sentence reviews to the list, replacing this reviewer's older review of the same one."""
    kept = json.loads(SENTENCES.read_text()) if SENTENCES.exists() else []
    lines = []
    for entry in entries:
        same = [r for r in kept if (r["notation"], r["reviewedBy"]) == (entry["notation"], reviewer)]
        if any(r["reviewedOn"] > entry["reviewedOn"] for r in same):
            lines.append(f"kept the newer review of: {entry['notation']}")
            continue
        kept = [r for r in kept if r not in same]
        fields = ("notation", "result", "notes", "fingerprint", "reviewedOn")
        kept.append({k: entry[k] for k in fields} | {"reviewedBy": reviewer})
        lines.append(f"{entry['result']} sentence: {entry['notation']}")
    if entries:
        SENTENCES.write_text(json.dumps(kept, indent=2, ensure_ascii=False) + "\n")
    return lines


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("files", nargs="+", type=Path, metavar="REVIEW.json")
    args = parser.parse_args()

    reviews = []
    for file in args.files:
        try:
            review = json.loads(file.read_text())
            check_file(review)
        except (OSError, ValueError, ReviewError) as err:
            parser.exit(1, f"{file}: {err}. Nothing was changed.\n")
        reviews.append(review)

    failed = False
    for review in reviews:
        reviewer = review["reviewer"].strip()
        for entry in review["clips"]:
            try:
                print(apply_clip(entry, reviewer))
            except ReviewError as err:
                print(f"REFUSED {entry['gloss']}: {err}", file=sys.stderr)
                failed = True
        for line in apply_sentences(review["sentences"], reviewer):
            print(line)
    sys.exit(failed)


if __name__ == "__main__":
    main()
