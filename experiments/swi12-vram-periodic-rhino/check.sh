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
admitted=${EXPECTED_ADMITTED:-5}
for n in {0..5};do
    "${arm}as" --defsym "variant=$n" "$here/periodic.s" -o "$d/test.o"
    "${arm}ld" -Ttext 0x08000000 "$d/test.o" -o "$d/test.elf"
    "${arm}objcopy" -O binary "$d/test.elf" "$d/vram.gba"
    timeout 10s python3 "$root/java/tests/holdout/snapshot_mgba.py" "$ref" "$d/vram.gba" >"$d/ref$n"
    read -r a b r0 r1 rest <"$d/ref$n"
    packed=$("${arm}nm" "$d/test.elf" | awk '$3=="packed" {print $1}')
    src2=$(printf '%08x' "$((16#$packed+7))")
    src3=$(printf '%08x' "$((16#$packed+8))")
    src4=$(printf '%08x' "$((16#$packed+9))")
    case "$n" in
      0) expect="66557bad bbaa9988 $src2 06020002";;
      1) expect="7bad4433 bbaa9988 $src3 06078045";;
      2) expect="7bad4433 bbaa9988 $src2 06fe0064";;
      3) expect="7bad4433 bbaa9988 $src2 06040000";;
      4) expect="7bad4433 bbaa9988 $src2 07000000";;
      5) expect="7bad4433 bbaafa62 $src4 07000002";;
    esac
    [[ "$a $b $r0 $r1" == "$expect" ]] || { echo "variant $n oracle: $(cat "$d/ref$n")" >&2; exit 1; }
    mkdir "$d/rhino$n"
    timeout 25s "${j}java" -Xmx128m -cp "$d/driver:$rhino" RhinoLz77Compiler "$d/stage" "$d/vram.gba" "$d/rhino$n"
    timeout 10s node "$root/tools/recompiler.js" "$d/vram.gba" 180 --java-dir "$d/node$n" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --record-cursors --mono-glyphs \
        --local-arm-dispatch --bios-visual --irq-bootstrap
    diff -qr "$d/node$n" "$d/rhino$n"
    rm "$d/vram.gba"
    "${j}javac" --release 8 -d "$d/classes$n" "$d/rhino$n/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/PeriodicVramProbe.java"
    GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "$d/classes$n" com.gba2apk.game.PeriodicVramProbe "$n" "$admitted" >"$d/java$n"
    if ((n<admitted));then
        test -s "$d/rhino$n/NativeBiosVisual.java"
        diff -u "$d/ref$n" "$d/java$n"
    else
        test ! -e "$d/rhino$n/NativeBiosVisual.java"
        grep -F 'refuses but stock Game' "$d/java$n"
    fi
done
echo "PASS direct BIOS periodic VRAM: $admitted mGBA/JVM exact positives and $((6-admitted)) pre-write refusals; Rhino/Node byte-identical"
