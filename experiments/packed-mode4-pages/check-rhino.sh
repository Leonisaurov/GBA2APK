#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
[[ $# == 2 ]] || { echo "Usage: $0 local-pinned-babel.js local-pinned-rhino.jar" >&2; exit 2; }
here="$(cd -- "$(dirname -- "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
babel="$(realpath -e "$1")"; rhino="$(realpath -e "$2")"
printf '%s  %s\n' \
    7acf405141ca9e611b6d40aeef52071432d5f387cf906fc3556fb9f0b1a28601 "$babel" \
    e7ff37ec00b4c19ea16f42b5b3a601616d559dbb76e65bc9d094bd6bda2a925d "$rhino" | sha256sum -c -
d="$(mktemp -d)"; trap 'rm -rf "$d"' EXIT
a="${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}"
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
mkdir "$d"/{stage,classes,rhino}
"${a}as" -mcpu=arm7tdmi "$here/fixture.s" -o "$d/fixture.o"
"${a}objcopy" -O binary "$d/fixture.o" "$d/fixture.gba"
node "$here/prepare.js" "$d/fixture.gba" "$d" after
bash "$root/factory/stage-compiler.sh" "$d/stage"
node "$root/factory/lower-bundle-syntax.js" "$d/stage" "$babel"
"${j}javac" --release 8 -cp "$rhino" -d "$d/classes" "$root/experiments/heap-lz77-rhino/RhinoLz77Compiler.java"
timeout 60 "${j}java" -Xmx384m -cp "$d/classes:$rhino" RhinoLz77Compiler "$d/stage" "$d/fixture.gba" "$d/rhino"
node "$root/tools/recompiler.js" "$d/fixture.gba" 180 --no-cartridge --profile "$root/tools/profile-empty.json" --java-dir "$d/node"
rm "$d/fixture.gba" "$d/fixture.o"
test -s "$d/rhino/NativeVideo.java"
cmp "$d/rhino/NativeVideo.java" "$d/node/NativeVideo.java"
echo 'PASS pinned Rhino and Node emit byte-identical Java for both Mode4 pages'
