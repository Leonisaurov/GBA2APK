#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "Uso: $0 directorio-con-ARM_Any.gba-y-THUMB_DataProcessing.gba" >&2;exit 2; }
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
inputs=$(realpath -e "$1")
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
# Public author fixtures, pinned to DenSinH/FuzzARM commit a675329c.
(cd "$inputs"; sha256sum -c <<'HASH'
5db4e020a61a0760043cb66b7149fa1777501080dbfc1b956c9600d44a4500f5  ARM_Any.gba
ad48a27d7a956f703a8813358f61de866b0e9a9988fb5603c7b2af91d38b0adc  THUMB_DataProcessing.gba
HASH
)
for title in ARM_Any THUMB_DataProcessing;do
    node "$root/tools/recompiler.js" "$inputs/$title.gba" 10000 --java-dir "$d/$title" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --record-cursors --audit "$d/$title.json"
    "${j}javac" --release 8 -d "$d/$title/classes" "$d/$title"/*.java \
        "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ExternalRecordFieldsProbe.java"
    "${j}java" -cp "$d/$title/classes" com.gba2apk.game.ExternalRecordFieldsProbe "$inputs/$title.gba" 0x4cc
done
echo 'PASS dos lectores externos sin cartucho; no prueba la ejecución completa de FuzzARM'
