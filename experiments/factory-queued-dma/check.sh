#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 2 ]] || { echo "Usage: $0 pinned-babel.js pinned-rhino.jar" >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
babel=$(realpath -e "$1"); rhino=$(realpath -e "$2")
printf '%s  %s\n' \
  7acf405141ca9e611b6d40aeef52071432d5f387cf906fc3556fb9f0b1a28601 "$babel" \
  e7ff37ec00b4c19ea16f42b5b3a601616d559dbb76e65bc9d094bd6bda2a925d "$rhino" | sha256sum -c -
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
mkdir "$d"/{stage,classes}
node "$root/tools/tests/heap-lz77-assets.js" "$d"
node "$here/fixtures.js" "$d"
bash "$root/factory/stage-compiler.sh" "$d/stage"
node "$root/factory/lower-bundle-syntax.js" "$d/stage" "$babel"
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${j}javac" --release 8 -cp "$rhino" -d "$d/classes" "$root/experiments/heap-lz77-rhino/RhinoLz77Compiler.java"
for kind in valid source-alias unowned-queue;do
    mkdir "$d/rhino-$kind"
    timeout 25s "${j}java" -Xmx128m -cp "$d/classes:$rhino" RhinoLz77Compiler "$d/stage" "$d/two-region-$kind.gba" "$d/rhino-$kind"
    timeout 12s node "$root/tools/recompiler.js" "$d/two-region-$kind.gba" 180 --java-dir "$d/node-$kind" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --record-cursors --mono-glyphs \
        --local-arm-dispatch --bios-visual --irq-bootstrap
    diff -qr "$d/node-$kind" "$d/rhino-$kind"
    catalog="$d/rhino-$kind/NativeHeapLz77Assets.java"
    if [[ "$kind" == valid ]];then
        grep -Fq 0x8000800 "$catalog"
    elif [[ -e "$catalog" ]] && grep -Fq 0x8000800 "$catalog";then
        echo "incorrect scope: $kind" >&2; exit 1
    fi
done
rm "$d/"*.gba
read -r -a args <"$d/two-region.expect"
"${j}javac" --release 8 -d "$d/app" "$d/rhino-valid/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/TwoRegionProbe.java"
GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "$d/app" com.gba2apk.game.TwoRegionProbe "${args[@]}"
