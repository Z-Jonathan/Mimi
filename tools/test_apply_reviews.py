"""Run from tools/: uv run python -m unittest"""

import json
import tempfile
import unittest
from pathlib import Path

import apply_reviews
import retarget
from apply_reviews import ReviewError

# The same motion and hash are in src/review/review.test.ts.
SEEN = {
    "frames": [{"rightHand": [0, 0, 0, 1], "head": [-0.0, 0.6, 0, 0.8]}, {}],
    "face": [{"jawOpen": 0.1}, {}],
    "in": 0,
    "out": 1,
}
HASH = "0ba45dffb8376f1524b99daec80679881c0ce8f0be1c9a8d31a448fc88949f01"


class ApplyReviews(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        for module, name, value in (
            (retarget, "CLIPS", self.folder),
            (apply_reviews, "SENTENCES", self.folder / "out" / "sentences.json"),
        ):
            self.addCleanup(setattr, module, name, getattr(module, name))
            setattr(module, name, value)
        apply_reviews.SENTENCES.parent.mkdir()
        retarget.write_clip("X", [{"head": [0.0, 0.0, 0.0, 1.0]}], 0, 0, "test", "x", retarget.MIRRORED_NOTE)

    def clip(self):
        return json.loads((self.folder / "X.json").read_text())

    def entry(self, **changes):
        return {
            "gloss": "X", "result": "pass", "notes": "", "reviewedOn": "2026-12-26",
            "fingerprint": apply_reviews.fingerprint(self.clip()),
        } | changes

    def test_fingerprint_matches_the_review_page(self):
        self.assertEqual(apply_reviews.fingerprint(SEEN), HASH)

    def test_pass_changes_only_the_review(self):
        before = self.clip()
        apply_reviews.apply_clip(self.entry(), "Ann")
        want = before | {"reviewed": True, "reviewedBy": "Ann", "reviewedOn": "2026-12-26"}
        self.assertEqual(self.clip(), want)

    def test_fail_stays_unreviewed_and_is_not_overwritten_by_a_converter(self):
        apply_reviews.apply_clip(self.entry(result="fail", notes="Too low."), "Ann")
        clip = self.clip()
        self.assertIs(clip["reviewed"], False)
        self.assertEqual(clip["reviewedBy"], "Ann")
        self.assertEqual(clip["reviewNotes"], f"{retarget.MIRRORED_NOTE} Too low.")
        self.assertFalse(retarget.write_clip("X", clip["frames"], 0, 0, "test", "x"))

    def test_a_later_review_replaces_the_signers_notes_only(self):
        apply_reviews.apply_clip(self.entry(result="fail", notes="Too low."), "Ann")
        with self.assertRaisesRegex(ReviewError, "newer"):
            apply_reviews.apply_clip(self.entry(reviewedOn="2026-12-25"), "Bo")
        line = apply_reviews.apply_clip(self.entry(reviewedOn="2026-12-27", notes="Good."), "Bo")
        self.assertIn("replaces Ann's review", line)
        self.assertEqual(self.clip()["reviewNotes"], f"{retarget.MIRRORED_NOTE} Good.")

    def test_refuses_a_changed_clip_and_unknown_names(self):
        old = self.entry()
        retarget.write_clip("X", [{"head": [1.0, 0.0, 0.0, 0.0]}], 0, 0, "test", "x")
        with self.assertRaisesRegex(ReviewError, "changed"):
            apply_reviews.apply_clip(old, "Ann")
        for gloss in ("../X", "Y"):
            with self.assertRaisesRegex(ReviewError, "no such"):
                apply_reviews.apply_clip(self.entry(gloss=gloss), "Ann")

    def test_sentences_are_kept_apart_from_the_clips(self):
        before = self.clip()
        entry = {"notation": "X", "result": "fail", "notes": "Stiff.", "fingerprint": "f", "reviewedOn": "2026-12-26"}
        apply_reviews.apply_sentences([entry], "Ann")
        apply_reviews.apply_sentences([entry], "Bo")
        apply_reviews.apply_sentences([entry | {"result": "pass", "notes": ""}], "Ann")
        saved = json.loads(apply_reviews.SENTENCES.read_text())
        self.assertEqual([(r["reviewedBy"], r["result"]) for r in saved], [("Bo", "fail"), ("Ann", "pass")])
        self.assertEqual(self.clip(), before)

    def test_checks_the_file(self):
        good = {
            "format": "mimi-review", "version": 1, "reviewer": "Ann", "fluentSigner": True,
            "clips": [self.entry()], "sentences": [],
        }
        apply_reviews.check_file(good)
        for bad in (
            [],
            good | {"version": 2},
            good | {"reviewer": " "},
            good | {"fluentSigner": False},
            good | {"clips": None},
            good | {"clips": [self.entry(result="maybe")]},
            good | {"clips": [self.entry(result="fail")]},
            good | {"clips": [self.entry(reviewedOn="today")]},
            good | {"clips": [{"gloss": "X"}]},
        ):
            with self.assertRaises(ReviewError):
                apply_reviews.check_file(bad)


if __name__ == "__main__":
    unittest.main()
