#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
base="$root/java/src/com/gba2apk/game"
"${j}javac" --release 8 -d "$d" "$base/TimedDma.java" "$base/AffineLineLatch.java" "$root/java/tests/AffineLineLatchProbe.java"
if (($# > 1)); then
    echo "Usage: $0 [authored BGX expected.png]" >&2
    exit 2
fi
if (($# == 1)); then
    python3 - "$root" "$1" "$d/bgx-normalized.png" <<'PYTHON'
from pathlib import Path
from PIL import Image
import runpy
import sys
(root, source, output) = map(Path, sys.argv[1:])
snapshot = runpy.run_path(str(root / "tools/check-external-graphics.py"))["snapshot_cases"]
image = Image.new("RGB", (240,160))
image.putdata(snapshot(source, None)["bgx"])
image.save(output)
PYTHON
    set -- "$d/bgx-normalized.png"
fi
"${j}java" -cp "$d" com.gba2apk.game.AffineLineLatchProbe "$@"
