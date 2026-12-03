#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
prefix=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
java=${JAVA:-java}
if [[ -n "${JAVAC:-}" ]]; then compiler=("$JAVAC" -J-Xmx384m)
elif command -v javac >/dev/null; then compiler=(javac -J-Xmx384m)
else compiler=("$java" -Xmx384m -m jdk.compiler/com.sun.tools.javac.Main)
fi
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
for mode in complete padding; do
    out="$work/$mode"
    mkdir "$out"
    pad=0; [[ "$mode" != padding ]] || pad=1
    "${prefix}as" --defsym PAD="$pad" "$here/holdout.s" -o "$out/holdout.o"
    "${prefix}ld" -T "$here/../compiler-matrix/layout.ld" "$out/holdout.o" -o "$out/holdout.elf"
    "${prefix}objcopy" -O binary "$out/holdout.elf" "$out/holdout.gba"
    "${prefix}nm" -P -S --defined-only "$out/holdout.elf" > "$out/fields.nm"
    node "$root/tools/recompiler.js" "$out/holdout.gba" 256 --java-dir "$out/gen" \
        --profile "$root/tools/profile-empty.json" --no-cartridge
done
cmp "$work/complete/holdout.gba" "$work/padding/holdout.gba"
diff -qr "$work/complete/gen" "$work/padding/gen"
# A forged symbol extent looks numerically valid at a zero byte, but
# overlapping ownership with the genuine zero word cannot issue a lease.
awk '$1=="field_zero"{zero=$3} {n++; lines[n]=$0} END {
    for(i=1;i<=n;i++){
        split(lines[i],f," ");
        if(f[1]=="field_flag") print f[1],f[2],zero,f[4]; else print lines[i];
    }
}' "$work/complete/fields.nm" > "$work/forged.nm"
if node "$here/weave.js" "$work/complete/gen" "$work/complete/holdout.gba" "$work/forged.nm" complete >"$work/forged.log" 2>&1; then
    echo "Accepted overlapping synthetic field ownership" >&2
    exit 1
fi
grep -Fq 'overlapping typed fields' "$work/forged.log"
test ! -e "$work/complete/gen/KnownInitRecord.java"
for mode in complete padding; do
    out="$work/$mode"
    node "$here/weave.js" "$out/gen" "$out/holdout.gba" "$out/fields.nm" "$mode"
    rm "$out/holdout.gba" "$out/holdout.elf" "$out/holdout.o" "$out/fields.nm"
    "${compiler[@]}" -source 8 -target 8 -d "$out/classes" "$out/gen/"*.java \
        "$root/java/src/com/gba2apk/game/"*.java "$here/InitializedRecordProbe.java"
    "$java" -Xmx128m -XX:ActiveProcessorCount=2 -cp "$out/classes" com.gba2apk.game.InitializedRecordProbe "$mode"
done
echo "PASS same bytes, different field authority: completed vs first unowned lane denied, with detached 0B writes and observable reads"
