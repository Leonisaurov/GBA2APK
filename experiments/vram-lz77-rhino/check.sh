#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 3 ]] || { echo "Usage: $0 local-pinned-babel.js local-pinned-rhino.jar trusted-mgba-libretro.so" >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$here/../.." && pwd)
babel=$(realpath -e "$1"); rhino=$(realpath -e "$2"); ref=$(realpath -e "$3")
printf '%s  %s\n' \
  7acf405141ca9e611b6d40aeef52071432d5f387cf906fc3556fb9f0b1a28601 "$babel" \
  e7ff37ec00b4c19ea16f42b5b3a601616d559dbb76e65bc9d094bd6bda2a925d "$rhino" | sha256sum -c -
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
mkdir "$d"/{stage,driver}
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
bash "$root/factory/stage-compiler.sh" "$d/stage"
node "$root/factory/lower-bundle-syntax.js" "$d/stage" "$babel"
"${j}javac" --release 8 -cp "$rhino" -d "$d/driver" "$root/experiments/heap-lz77-rhino/RhinoLz77Compiler.java"
for n in 0 1 2 3 4 5 6;do
    "${arm}as" --defsym "variant=$n" "$here/swi12-boundary.s" -o "$d/test.o"
    "${arm}ld" -Ttext 0x08000000 "$d/test.o" -o "$d/test.elf"
    "${arm}objcopy" -O binary "$d/test.elf" "$d/vram.gba"
    timeout 10s python3 "$root/java/tests/holdout/snapshot_mgba.py" "$ref" "$d/vram.gba" >"$d/ref$n"
    read -r a b r0 r1 rest <"$d/ref$n"
    case "$n" in
      0) expect='7bad4433 bbaa9988 08000273 06000604';;
      1) expect='7bad4433 bbaa9988 08000274 06000605';;
      2) expect='66554433 bbaa9988 08000272 06000603';;
      3) expect='ad004433 bbaa9988 08000273 06000605';;
      4) expect='7bad4433 bbaa9988 08000273 06018000';;
      5) expect='7bad4433 bbaa9988 08000274 06018001';;
      6) expect='66554433 bbaa9988 08000272 06017fff';;
    esac
    [[ "$a $b $r0 $r1" == "$expect" ]]
    mkdir "$d/rhino$n"
    timeout 25s "${j}java" -Xmx128m -cp "$d/driver:$rhino" RhinoLz77Compiler "$d/stage" "$d/vram.gba" "$d/rhino$n"
    timeout 10s node "$root/tools/recompiler.js" "$d/vram.gba" 180 --java-dir "$d/node$n" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --record-cursors --mono-glyphs \
        --local-arm-dispatch --bios-visual --irq-bootstrap
    diff -qr "$d/node$n" "$d/rhino$n"
    if ((n==1));then
        timeout 10s node "$root/tools/recompiler.js" "$d/vram.gba" 180 --java-dir "$d/attached" --profile "$root/tools/profile-empty.json"
        "${j}javac" --release 8 -d "$d/attachedJ" "$d/attached/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/VramLzBoundaryProbe.java"
        timeout 10s "${j}java" -cp "$d/attachedJ" com.gba2apk.game.VramLzBoundaryProbe "$n" "$d/vram.gba"
    fi
    rm "$d/vram.gba"
    "${j}javac" --release 8 -d "$d/classes$n" "$d/rhino$n/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/VramLzBoundaryProbe.java"
    GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "$d/classes$n" com.gba2apk.game.VramLzBoundaryProbe "$n" >"$d/java$n"
    case "$n" in
      0|1|4) test -s "$d/rhino$n/NativeBiosVisual.java"; diff -u "$d/ref$n" "$d/java$n";;
      *) test ! -e "$d/rhino$n/NativeBiosVisual.java"; grep -F 'refuses before' "$d/java$n";;
    esac
done
echo 'PASS Node/Rhino typed SWI 0x12 admission and JVM/mGBA HLE on admitted cases; conservative rejections preserved'
