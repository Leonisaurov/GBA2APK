#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
[[ $# == 1 ]] || { echo 'Usage: check.sh DETACHED_APOTRIS_CLASSPATH' >&2;exit 2; }
IFS=: read -ra entries <<<"$1"
cp_value=
for entry in "${entries[@]}";do
    [[ -n "$entry" ]] || { echo 'Empty classpath item' >&2; exit 2; }
    p=$(realpath -e -- "$entry"); cp_value+=${cp_value:+:}$p
done
[[ -n "$cp_value" ]] || exit 2
java="${JAVA_HOME:+$JAVA_HOME/bin/}java"
sha=4691845d1b45608f162479b5e7d1eed56088dc7720d2591d74b274d5c103f83b
here="$(cd "$(dirname "$0")"&& pwd)"
d="$(mktemp -d)";trap 'rm -rf -- "$d"' EXIT
: >"$d/empty"
run(){
    local name=$1 frames=$2 keys=$3 interval=$4; shift 4
    env -i PATH="$PATH" LANG=C GBA2APK_REQUIRE_DETACHED=1 GBA2APK_EXPECT_ROM_SHA256="$sha" \
        GBA2APK_KEYS="$keys" GBA2APK_WRITE_SAVE="$d/$name.sav" \
        GBA2APK_CAPTURE_DIR="$d/$name-capture" GBA2APK_CAPTURE_INTERVAL="$interval" \
        "$@" timeout 45 "$java" -Xmx384m -XX:ActiveProcessorCount=1 -cp "$cp_value" \
        com.gba2apk.game.Headless "$d/empty" --raw "$frames" >"$d/$name.log" 2>&1
}
complete(){
    local name=$1 frames=$2;shift 2
    if ! run "$name" "$frames" "$@";then
        # A short stderr excerpt is useful; durable artifacts never leave mktemp.
        tail -4 "$d/$name.log" >&2;return 1
    fi
    grep -Fxq "GBA2APK_DETACHED_COMPLETE frames=$frames" "$d/$name.log"
}
# Same authored-ROM restart route as java/check-apotris-gameplay.sh:
# placement, hard drops to Game Over, confirm, then Play Again.
cold='172:1,176:0,212:1,216:0,252:1,256:0,292:1,296:0'
played="$cold,332:1,336:0,497:20,501:0,512:1,516:0,532:40,536:0,562:8,566:0,592:8,596:0,724:40,728:0,748:1,752:0,766:40,770:0"
for ((frame=806;frame<=1094;frame+=24));do played+=",${frame}:40,$((frame+4)):0";done
played+=',1110:8,1114:0,1140:1,1144:0,1170:1,1174:0,1200:1,1204:0,1230:1,1234:0,1260:1,1264:0,1290:1,1294:0'
complete played 1450 "$played" 1450
python3 - "$d" <<'PY'
from pathlib import Path
import sys
d=Path(sys.argv[1])
(d/"erased-input.sav").write_bytes(bytes([255])*65536)
# Independent malformed input, not a modification of the generated save.
(d/"truncated-input.sav").write_bytes(bytes([255])*65535)
PY
complete reopened 400 "$cold" 20 GBA2APK_LOAD_SAVE="$d/played.sav"
complete fresh 400 "$cold" 20
complete erased 400 "$cold" 20 GBA2APK_LOAD_SAVE="$d/erased-input.sav"
if run truncated 1 "" 1 GBA2APK_LOAD_SAVE="$d/truncated-input.sav";then
    echo 'Invalid battery length was accepted' >&2;exit 1
fi
grep -Fq 'Guardado: tama' "$d/truncated.log"
! grep -Eq '^GBA2APK_DETACHED_(READY|COMPLETE)|^FRAME ' "$d/truncated.log"
test ! -e "$d/truncated.sav"
python3 "$here/verify.py" "$d"
printf '%s\n' 'PASS truncated synthetic SRAM refused before READY/frame/write'
