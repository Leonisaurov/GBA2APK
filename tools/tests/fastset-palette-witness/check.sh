#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo 'Usage: check.sh <trusted mgba_libretro.so>' >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
for isa in arm thumb; do
  for boundary in 0 1; do
    python3 "$here/make_guest.py" "$dir/test.gba" "$isa" "$boundary"
    GBA2APK_READ_BINARY_GRID=1 python3 "$here/../cpuset-double-witness/run_reference.py" "$1" "$dir/test.gba" "$dir" > "$dir/$isa-$boundary"
  done
done
python3 - "$dir" <<'PY'
from pathlib import Path
import sys
base = Path(sys.argv[1])
for isa in ("arm", "thumb"):
    for boundary in (0, 1):
        data = [int(x,16) for x in (base / f"{isa}-{boundary}").read_text().split()]
        expected = [0x55aa] + [0x01e0, 0x05c2] * 8
        if not boundary:
            expected.append(0x1234)
        assert data[:len(expected)] == expected, (isa,boundary,data)
print("PASS mGBA ARM/Thumb FastSet one-word RGB555 fills, all 64 cells and valid PRAM canaries")
PY
