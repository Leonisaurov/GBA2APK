#!/usr/bin/env python3
"""Validate Apotris 4.2.0 restart landmarks and movement without color parity."""
from pathlib import Path
from runpy import run_path
import sys

helper = run_path(str(Path(__file__).with_name("verify-apotris-gameplay.py")))
rgb, crop = helper["rgb"], helper["crop"]


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def silhouette(pixels):
    """Only the top of the playfield: isolate the saturated falling piece.

    Pink and blue both qualify; the yellow board and the pink UI border are
    excluded by this region and predicate. Do not require the same palette.
    """
    hits = set()
    for y in range(19):
        for x in range(91, 145):
            at = (y * 240 + x) * 3
            r, g, b = pixels[at:at + 3]
            if (r - g > 11 and b - g >= 2) or (b - r > 17 and b - g >= 4):
                hits.add((x, y))
    return hits


def verify(root):
    def read(branch, f):
        return rgb(root / branch / f"frame-{f:04}.ppm")

    for branch in ("neutral", "active"):
        log = (root / f"{branch}.log").read_text().splitlines()
        require("GBA2APK_DETACHED_READY" in log
                and f"GBA2APK_DETACHED_COMPLETE frames={1330 if branch == 'active' else 1450}" in log,
                f"{branch}: fresh detached run did not complete")
        ref = f"ref-{branch}"
        for f, name in ((1100, "Game Over"), (1120, "Done")):
            require(read(branch, f) == read(ref, f + 6), f"{branch}: {name} differs")
        for f, name, rect in ((1150, "Play Again", (96, 86, 149, 104)),
                              (1180, "READY", (95, 79, 144, 89)),
                              (1300, "reset score", (62, 39, 73, 49))):
            screen = read(branch, f)
            roi = crop(screen, *rect)
            require(roi == crop(read(ref, f + 6), *rect)
                    and len(set(roi)) > 5, f"{branch}: {name} landmark differs")
        # Before the next piece, the cleared board outside the READY lettering
        # must match the reference, not the preceding Game Over overlay.
        ready = read(branch, 1180)
        expected = read(ref, 1186)
        for region in ((84, 3, 156, 79), (84, 89, 156, 157)):
            require(crop(ready, *region) == crop(expected, *region),
                    f"{branch}: the new board is not empty at READY")
        piece = silhouette(read(branch, 1300))
        # Both runs spawn centrally. Queue/piece identity may diverge after
        # reset; compare motion within each backend, not silhouettes between them.
        reference_piece = silhouette(read(ref, 1306))
        for candidate in (piece, reference_piece):
            require(len(candidate) >= 100 and {x for x, _ in candidate} == set(range(112, 128)),
                    f"{branch}: no central piece after restart")
        print(f"{branch}: Game Over, Done, Play Again, READY, cleared board, score zero and new piece verified")

    for offset, prefix in ((0, ""), (6, "ref-")):
        before = 1310 + offset
        require(read(f"{prefix}neutral", before) == read(f"{prefix}active", before),
                f"{prefix}branches differ before Left")
        for frame in (1320 + offset, 1330 + offset):
            base = silhouette(read(f"{prefix}neutral", frame))
            left = silhouette(read(f"{prefix}active", frame))
            require(len(base) >= 100 and left == {(x - 8, y) for x, y in base},
                    f"{prefix}F{frame}: Left did not translate the new piece exactly 8 px")
    print("Left moved the new piece 8 px and held that displacement after release; no palette parity claimed")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: verify-apotris-restart.py DIRECTORY")
    verify(Path(sys.argv[1]))
