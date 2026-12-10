#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "Usage: check.sh <trusted mgba_libretro.so>" >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../../.." && pwd)
dir=$(mktemp -d)
trap 'rm -rf "$dir"' EXIT
mkdir "$dir/ref"
args=()
for scratch in 0x02002100 0x020034c0; do
  for suffix in 0 0x11; do
    name="$dir/${scratch}-${suffix}"
    python3 "$here/make_guest.py" "$name.gba" "$scratch" "$suffix"
    GBA2APK_READ_BINARY_GRID=1 python3 "$root/tools/tests/cpuset-double-witness/run_reference.py" "$1" "$name.gba" "$dir/ref" > "$name.txt"
    args+=("$name.txt")
  done
done
rm "$dir/"*.gba
node "$root/tools/tests/mp2k-mixer.js" "$dir/generated"
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then jc=("${j}javac" --release 8)
else jc=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8); fi
"${jc[@]}" -d "$dir/classes" "$dir/generated/"*.java "$root"/java/src/com/gba2apk/game/*.java \
  "$root/java/tests/Mp2kMixerProbe.java"
"${j}java" -cp "$dir/classes" com.gba2apk.game.Mp2kMixerProbe "${args[@]}"
echo 'PASS full ARM oracle comparison: four scratch grids, all 288 bytes including canaries'
