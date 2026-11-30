#!/usr/bin/env bash
set -Eeuo pipefail
extended=false
if [[ ${1:-} == --extended ]];then extended=true;shift;fi
[[ $# == 1 || $# == 2 ]] || { echo "Uso: $0 [--extended] directorio-con-ROMs [mgba_libretro.so]" >&2; exit 2; }
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
inputs=$(realpath -e "$1")
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
(cd "$inputs"; sha256sum -c <<'HASH'
5db4e020a61a0760043cb66b7149fa1777501080dbfc1b956c9600d44a4500f5  ARM_Any.gba
ad48a27d7a956f703a8813358f61de866b0e9a9988fb5603c7b2af91d38b0adc  THUMB_DataProcessing.gba
HASH
)
titles=(ARM_Any THUMB_DataProcessing)
if "$extended";then
    (cd "$inputs"; sha256sum -c <<'HASH'
c9b96170c8a511eb3bb8adcf42fbf39eb51be09bbe0470150a51224238ea2f64  ARM_DataProcessing.gba
c89d9e0894d9ef5af5de6bf7819b32383acad535ec5ab8c7e5b4f6278dff34f6  THUMB_Any.gba
266e3d4f1dc231aadf9d296b13897cdc0de4c3cef73cf0c83806c0cef3422269  FuzzARM.gba
HASH
    )
    titles+=(ARM_DataProcessing THUMB_Any FuzzARM)
fi
for title in "${titles[@]}";do
    echo "$title"
    node "$root/tools/recompiler.js" "$inputs/$title.gba" 10000 --java-dir "$d/$title" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --record-cursors --typed-crt \
        --mono-glyphs --local-arm-dispatch --audit "$d/$title.json"
    "${j}javac" --release 8 -d "$d/$title/classes" "$d/$title"/*.java \
        "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/FuzzArmTerminalProbe.java"
    "${j}java" -Xmx210m -cp "$d/$title/classes" com.gba2apk.game.FuzzArmTerminalProbe "$d/$title.ppm"
    if [[ $# == 2 ]];then
        python3 "$root/tools/tests/compare_mgba.py" "$2" "$inputs/$title.gba" "$d/$title.ppm" \
            --frames 1000 --stable 100
    fi
done
