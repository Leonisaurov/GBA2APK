#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo=$(cd -- "${1:?checkout path}" && pwd)
p=${ARM_TOOLCHAIN_PREFIX:-arm-none-eabi-}
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
for t in late early observe safe-prep clobber bad-edge bad-arm; do
 case $t in early) f=EARLY;; observe) f=OBSERVE_R0;; safe-prep) f=PREP_SAFE;; clobber) f=PREP_CLOBBER;; bad-edge) f=BAD_EDGE;; bad-arm) f=BAD_ARM;; *) f=DEFAULT;; esac
 "${p}as" --defsym "$f=1" "$here/closed-arm-copy.s" -o "$d/$t.o"
 "${p}ld" -Ttext=0x08000000 -e _start -o "$d/$t.elf" "$d/$t.o"
 "${p}objcopy" -O binary "$d/$t.elf" "$d/$t.gba"
done
node "$here/inspect.js" "$d" "$repo"
if [[ $# == 2 ]]; then
 for variant in late early observe safe-prep; do
  python3 "$repo/tools/tests/compare_mgba.py" "$2" "$d/$variant.gba" "$d/ref-$variant" --frames 3 --capture-frames 3
  python3 - "$d/ref-$variant/frame-0003.ppm" <<'PY'
from pathlib import Path
import sys
rgb=Path(sys.argv[1]).read_bytes().split(b'\n',3)[3][:3]
assert rgb[0]==0 and rgb[1]>=248 and rgb[2]==0, rgb
PY
 done
fi
