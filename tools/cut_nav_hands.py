"""Cuts the letters M and I out of a fingerspelling chart, for the landing page's nav.

The chart draws black lines on nothing. The hands go on a dark background, so
each one gets a light shape behind its lines.
Usage: python3 tools/cut_nav_hands.py public/landing/signs.svg
"""

import re
import sys
from pathlib import Path

# The path that draws each letter in the chart.
PATHS = {"m": "dp_path197", "i": "dp_path193"}
LIGHT, DARK = "#f5f5f5", "#0d0d0d"
OUT = Path(__file__).parent.parent / "public" / "landing"


def points(d: str) -> list[tuple[float, float]]:
    n = [float(v) for v in re.findall(r"-?\d+\.?\d*(?:e-?\d+)?", d)]
    return list(zip(n[::2], n[1::2]))


def box(d: str) -> tuple[float, float, float, float]:
    xs, ys = zip(*points(d))
    return min(xs), min(ys), max(xs), max(ys)


def area(d: str) -> float:
    x0, y0, x1, y1 = box(d)
    return (x1 - x0) * (y1 - y0)


def main(chart: str) -> None:
    text = Path(chart).read_text()
    for letter, path_id in PATHS.items():
        tag = re.search(rf'<path id="{path_id}"[^>]*>', text)
        if not tag:
            sys.exit(f"{chart} has no path {path_id}")
        d = re.search(r' d="([^"]*)"', tag[0])[1]
        if set(re.findall(r"[A-DF-Za-df-z]", d)) - set("MLCZ"):
            sys.exit(f"{path_id} uses path commands this script can't read")
        d = re.sub(r"-?\d+\.\d+", lambda m: f"{float(m[0]):.1f}", d)
        outline = max(re.findall(r"M[^M]*", d), key=area).strip()
        x0, y0, x1, y1 = box(outline)
        view = f"{x0 - 1:.1f} {y0 - 1:.1f} {x1 - x0 + 2:.1f} {y1 - y0 + 2:.1f}"
        svg = (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view}">'
            f'<path fill="{LIGHT}" d="{outline}"/><path fill="{DARK}" d="{d}"/></svg>\n'
        )
        (OUT / f"hand-{letter}.svg").write_text(svg)
        print(letter, view, len(svg))


if __name__ == "__main__":
    main(sys.argv[1])
