#!/usr/bin/env bash
# Optional; caller supplies legal Apotris 4.2.0, mGBA libretro and existing Java classes.
set -Eeuo pipefail
umask 077
variant=placement
case ${1-} in
    --hold) variant=hold; shift ;;
    --restart) variant=restart; shift ;;
    --battery) variant=battery; shift ;;
    --stats-frontier) variant=stats-frontier; shift ;;
esac
if [[ $# != 4 ]]; then
    echo "Usage: $0 [--hold|--restart|--battery|--stats-frontier] APOTRIS_4_2_0.gba MGBA_LIBRETRO.so CLASSPATH NEW_OUTPUT_DIRECTORY" >&2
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
if [[ $variant == stats-frontier ]]; then
    keys='180:8,184:0,220:80,224:0,240:80,244:0,260:1,264:0'
    if env -u GBA2APK_RESUME -u GBA2APK_LOAD_SAVE -u GBA2APK_WRITE_SAVE         -u GBA2APK_SNAPSHOT_DIR -u GBA2APK_SNAPSHOT_FRAMES -u GBA2APK_CAPTURE_DIR         GBA2APK_REQUIRE_DETACHED=1 GBA2APK_KEYS="$keys" "$j" -Xmx450m -XX:ActiveProcessorCount=1 -cp "$classpath"         com.gba2apk.game.Headless "$out/empty" --raw 340 >"$out/java.log" 2>&1; then
        echo 'Stats passed the old frontier; validate the actual Stats screen in Java before reporting compatibility.' >&2
        exit 1
    fi
    node "$root/tools/classify-detached-stop.js" "$out/java.log" >"$out/frontier.json"
    python3 "$root/tools/tests/compare_mgba.py" "$core" "$rom" "$out/ref" --frames 346         --capture-frames 246,276,326,346 --keys '187:8,191:0,227:80,231:0,247:80,251:0,267:1,271:0'         >"$out/ref.log" 2>&1
    python3 "$root/java/tests/verify-apotris-stats-frontier.py" "$out" | tee "$out/result.txt"
    exit
fi
k='172:1,176:0,212:1,216:0,252:1,256:0,292:1,296:0,332:1,336:0,497:20,501:0,512:1,516:0,532:40,536:0,562:8,566:0,592:8,596:0'
placement=',724:40,728:0,748:1,752:0,766:40,770:0'
frames=800 ref_start=724 ref_end=806
if [[ $variant == hold ]]; then
    frames=900 ref_start=805 ref_end=906
    k+=$placement  # same starting board in both branches
fi
if [[ $variant == restart || $variant == battery ]]; then
    frames=1450
    # Repeated hard drops force Game Over; Start chooses Done.
    k+=$placement
    for i in $(seq 806 24 1094); do k+=",$i:40,$((i+4)):0"; done
    k+=',1110:8,1114:0'
fi
if [[ $variant == restart ]]; then
    # Confirm and choose Play Again, then compare the next piece.
    k+=',1140:1,1144:0,1170:1,1174:0,1200:1,1204:0,1230:1,1234:0,1260:1,1264:0,1290:1,1294:0'
fi
if [[ $variant == battery ]]; then
    run_detached() (
        unset GBA2APK_RESUME GBA2APK_SNAPSHOT_DIR GBA2APK_SNAPSHOT_INTERVAL GBA2APK_SNAPSHOT_FRAMES             GBA2APK_SNAPSHOT_QUIET_MAX_DEFER GBA2APK_VERIFY_AUDIO GBA2APK_COVERAGE_FILE             GBA2APK_CAPTURE_DIR GBA2APK_CAPTURE_INTERVAL GBA2APK_CAPTURE_FROM GBA2APK_LOAD_SAVE
        if [[ -n $1 ]]; then
            export GBA2APK_LOAD_SAVE="$1" GBA2APK_CAPTURE_DIR="$out/java-$2"
            export GBA2APK_CAPTURE_INTERVAL=320 GBA2APK_CAPTURE_FROM=320
        fi
        export GBA2APK_REQUIRE_DETACHED=1 GBA2APK_KEYS="$3" GBA2APK_WRITE_SAVE="$out/$2.sav"
        "$j" -Xmx450m -XX:ActiveProcessorCount=1 -cp "$classpath"             com.gba2apk.game.Headless "$out/empty" --raw "$4" >"$out/$2.log" 2>&1
    )
    # Same input and endpoint, except confirmation on the earned branch.
    run_detached "" unconfirmed "$k" 1150
    run_detached "" record "$k,1140:1,1144:0" 1150
    for branch in record unconfirmed; do
        run_detached "$out/$branch.sav" "cold-$branch" '180:8,184:0,220:1,224:0,260:1,264:0' 320
        python3 "$root/tools/tests/compare_mgba.py" "$core" "$rom" "$out/ref-$branch" --frames 326             --capture-frames 326 --keys '187:8,191:0,227:1,231:0,267:1,271:0'             --save-file "$out/$branch.sav" >"$out/ref-$branch.log" 2>&1
    done
    python3 "$root/java/tests/verify-apotris-battery.py" "$out" | tee "$out/result.txt"
    exit
fi
cd -- "$out"
for mode in active neutral; do
    keys=$k
    run_frames=$frames
    capture_interval=1
    capture_first=718
    if [[ $variant == restart ]]; then
        capture_interval=10
        capture_first=1100
        if [[ $mode == active ]]; then
            keys+=',1310:20,1314:0'
            run_frames=1330
        fi
    elif [[ $variant == hold ]]; then
        capture_first=799
        if [[ $mode == active ]]; then
            keys+=',808:100,812:0,828:100,832:0,850:40,854:0,875:100,879:0'
        else
            keys+=',850:40,854:0'
        fi
    elif [[ $mode == active ]]; then keys+=$placement; fi
    env -u GBA2APK_RESUME -u GBA2APK_LOAD_SAVE -u GBA2APK_WRITE_SAVE \
        -u GBA2APK_SNAPSHOT_DIR -u GBA2APK_SNAPSHOT_FRAMES -u GBA2APK_VERIFY_AUDIO -u GBA2APK_COVERAGE_FILE \
        GBA2APK_REQUIRE_DETACHED=1 GBA2APK_CAPTURE_DIR="$out/$mode" GBA2APK_CAPTURE_INTERVAL=$capture_interval GBA2APK_CAPTURE_FROM=$capture_first \
        GBA2APK_KEYS="$keys" "$j" -Xmx450m -XX:ActiveProcessorCount=1 -cp "$classpath" \
        com.gba2apk.game.Headless "$out/empty" --raw "$run_frames" >"$out/$mode.log" 2>&1
    # compare_mgba.py takes zero-based key frames; the empirically measured
    # input shift is +7 in these coordinates (equivalently +8 one-based).
    refkeys=$(awk -F: -v RS=, '{gsub(/[\n]/,"",$2);printf "%s%d:%s",NR==1?"":",",$1+7,$2;}' <<<"$keys")
    if [[ $variant == restart ]]; then
        ref_end=1446
        refcaptures=1106,1126,1156,1186,1306,1316,1326,1336,1446
    else
        refcaptures=$(seq -s, "$ref_start" "$ref_end")
    fi
    python3 "$root/tools/tests/compare_mgba.py" "$core" "$rom" "$out/ref-$mode" --frames "$ref_end" \
        --capture-frames "$refcaptures" --keys "$refkeys" >"$out/ref-$mode.log" 2>&1
done
if [[ $variant == restart ]]; then
    python3 "$root/java/tests/verify-apotris-restart.py" "$out" | tee "$out/result.txt"
else
    python3 "$root/java/tests/verify-apotris-gameplay.py" "$out" "$variant" | tee "$out/result.txt"
fi
