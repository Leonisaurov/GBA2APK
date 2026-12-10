#!/usr/bin/env bash
# Small, cart-free gates for resource ownership and long/indirect Thumb paths.
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
for test in indexed-absolute-thumb-dispatch retained-absolute-thumb-dispatch scaled-before-bound-thumb-dispatch long-thumb-return thumb-scene-methods \
            fast-scene-tiles scene-board-tiles stack-tile-assembly scoped-range-strings piece-tile-atlas \
            switched-tile-rows tint-palette-rows slotted-displacement-pairs periodic-coordinate-pairs; do
    mkdir "$d/$test"
    node "$root/tools/tests/$test.js" "$d/$test"
done
