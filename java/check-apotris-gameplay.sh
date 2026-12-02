#!/usr/bin/env bash
# Optional; caller supplies legal Apotris 4.2.0, mGBA libretro and existing Java classes.
set -Eeuo pipefail
umask 077
variant=placement
if [[ ${1-} == --hold ]]; then variant=hold; shift; fi
if [[ $# != 4 ]]; then
    echo "Usage: $0 [--hold] APOTRIS_4_2_0.gba MGBA_LIBRETRO.so CLASSPATH NEW_OUTPUT_DIRECTORY" >&2
    exit 2
fi
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
rom=$(realpath -- "$1")
core=$(realpath -- "$2")
out=$(realpath -m -- "$4")
[[ -f "$rom" && -f "$core" && ! -e "$out" ]] || { echo "Invalid external inputs or output already exists" >&2; exit 2; }
IFS=: read -ra parts <<<"$3"
classpath=
for dir in "${parts[@]}"; do
    [[ -d "$dir" || -f "$dir" ]] || { echo "Invalid classpath element" >&2; exit 2; }
    classpath+=${classpath:+:}$(realpath -- "$dir")
done
[[ -n "$classpath" ]] || exit 2
mkdir -- "$out"
: >"$out/empty"
j="${JAVA_HOME:+$JAVA_HOME/bin/}java"
k='172:1,176:0,212:1,216:0,252:1,256:0,292:1,296:0,332:1,336:0,497:20,501:0,512:1,516:0,532:40,536:0,562:8,566:0,592:8,596:0'
placement=',724:40,728:0,748:1,752:0,766:40,770:0'
frames=800 ref_start=724 ref_end=806
if [[ $variant == hold ]]; then
    frames=900 ref_start=805 ref_end=906
    k+=$placement  # same starting board in both branches
fi
cd -- "$out"
for mode in active neutral; do
    keys=$k
    if [[ $variant == hold ]]; then
        if [[ $mode == active ]]; then
            keys+=',808:100,812:0,828:100,832:0,850:40,854:0,875:100,879:0'
        else
            keys+=',850:40,854:0'
        fi
    elif [[ $mode == active ]]; then keys+=$placement; fi
    env -u GBA2APK_RESUME -u GBA2APK_LOAD_SAVE -u GBA2APK_WRITE_SAVE \
        -u GBA2APK_SNAPSHOT_DIR -u GBA2APK_SNAPSHOT_FRAMES -u GBA2APK_VERIFY_AUDIO -u GBA2APK_COVERAGE_FILE \
        GBA2APK_REQUIRE_DETACHED=1 GBA2APK_CAPTURE_DIR="$out/$mode" GBA2APK_CAPTURE_INTERVAL=1 \
        GBA2APK_KEYS="$keys" "$j" -Xmx450m -XX:ActiveProcessorCount=1 -cp "$classpath" \
        com.gba2apk.game.Headless "$out/empty" --raw "$frames" >"$out/$mode.log" 2>&1
    # compare_mgba.py takes zero-based key frames; the empirically measured
    # input shift is +7 in these coordinates (equivalently +8 one-based).
    refkeys=$(awk -F: -v RS=, '{gsub(/[\n]/,"",$2);printf "%s%d:%s",NR==1?"":",",$1+7,$2;}' <<<"$keys")
    python3 "$root/tools/tests/compare_mgba.py" "$core" "$rom" "$out/ref-$mode" --frames "$ref_end" \
        --capture-frames "$(seq -s, "$ref_start" "$ref_end")" --keys "$refkeys" >"$out/ref-$mode.log" 2>&1
done
python3 "$root/java/tests/verify-apotris-gameplay.py" "$out" "$variant" | tee "$out/result.txt"
