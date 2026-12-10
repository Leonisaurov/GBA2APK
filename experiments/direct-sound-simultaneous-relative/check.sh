#!/usr/bin/env bash
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
root=$(realpath "${1:?repository checkout}")
classes=$(realpath "${2:?already built detached classes}")
core=$(realpath "${3:?pinned mGBA libretro core}")
j=${JAVA:-java}
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
(cd "$classes/com/gba2apk/game" && sha256sum -c <<'SHA'
73f9ca74ac03f9e06508a8205dfc1ba7da0b161c370d3f6a730540dd192bb42d  Game.class
dee61d362853fcc42979c9853f3e5a92145a4c4735718fe466132c363d7f1982  Program.class
SHA
)
printf '%s  %s\n' 1ebfd9fe60ead75a5f949b617775a38febffd0cc13ac4f0eef14ab9cc1b6602f "$core" | sha256sum -c -
echo 'Stage 1: Java internal mono PCM differences, not cross-engine magnitudes'
"$j" -Xmx96m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main \
  -cp "$classes" -d "$d" "$here/MixedRelativeProbe.java"
"$j" -Xmx96m -XX:ActiveProcessorCount=1 -cp "$classes:$d" com.gba2apk.game.MixedRelativeProbe
echo 'Stage 2: mGBA within-reference relative spectral gains'
fixture="$root/tools/tests/dual-fifo-dac-fixture.js"
test "$(grep -c 'store(0x04000082,0x330e)' "$fixture")" = 2
test "$(grep -c 'store(0x04000082,0x730e)' "$fixture")" = 1
for mode in base aHalf bHalf; do
 case "$mode" in base) bits=e;; aHalf) bits=a;; bHalf) bits=6;; esac
 sed "s/0x330e/0x330$bits/g;s/0x730e/0x730$bits/g" "$fixture" > "$d/fixture.js"
 node "$d/fixture.js" "$d/$mode.gba" --psg
done
PYTHONPATH="$root/tools/tests" python3 -B - "$d" "$core" <<'PY'
from pathlib import Path
from compare_psg_mgba import native
import numpy as np
import sys
d, core = map(Path, sys.argv[1:])
values = []
for mode in ("base", "aHalf", "bHalf"):
    pcm, rate = native(core, d/(mode+".gba"), stereo=True)
    y = np.asarray(pcm)[round(.019*rate):round(.089*rate),0]
    t = np.arange(len(y))/rate
    w = np.hanning(len(y))
    values.append([abs(np.sum((y-y.mean())*w*np.exp(-2j*np.pi*f*t)))*2/w.sum()
                   for f in (512,1024,16777216/(128*(2048-1750)))])
assert min(values[0]) > 10
ratios = np.array(values[1:]) / np.array(values[0])
print("mGBA A-half, B-half rows; A(512), B(1024), PSG(~440) columns:", ratios)
assert np.max(np.abs(ratios - [[.5,1,1],[1,.5,1]])) < .03
PY
