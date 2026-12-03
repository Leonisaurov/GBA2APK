#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
binutils=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
java=${JAVA:-java}
if [[ -n "${JAVAC:-}" ]]; then compiler=("$JAVAC" -J-Xmx384m)
elif command -v javac >/dev/null; then compiler=(javac -J-Xmx384m)
else compiler=("$java" -Xmx384m -m jdk.compiler/com.sun.tools.javac.Main)
fi
: "${MGBA_CORE:?Set MGBA_CORE to an existing trusted mGBA libretro core}"
[[ -f "$MGBA_CORE" ]] || { echo "Missing mGBA libretro core: $MGBA_CORE" >&2; exit 2; }
for tool in "${binutils}as" "${binutils}ld" "${binutils}objcopy" "$java" "${compiler[0]}" node python3 timeout; do
    command -v -- "$tool" >/dev/null || { echo "Missing tool: $tool" >&2; exit 2; }
done
d="$(mktemp -d)"
trap 'rm -rf -- "$d"' EXIT
: > "$d/runtime-empty"
export GBA2APK_REQUIRE_DETACHED=1
for mode in 0 1 2 3; do
    p="$d/m$mode"
    mkdir "$p" "$p/classes"
    "${binutils}as" --defsym MODE="$mode" "$here/holdout.s" -o "$p/holdout.o"
    "${binutils}ld" -T "$here/../compiler-matrix/layout.ld" "$p/holdout.o" -o "$p/holdout.elf"
    "${binutils}objcopy" -O binary "$p/holdout.elf" "$p/holdout.gba"
    timeout 15 python3 "$here/oracle.py" "$MGBA_CORE" "$p/holdout.gba" "$mode"
    if ! timeout 30 node "$root/tools/recompiler.js" "$p/holdout.gba" 400 \
            --java-dir "$p/out" --profile "$root/tools/profile-empty.json" --no-cartridge > "$p/translate.log" 2>&1; then
        cat "$p/translate.log" >&2
        exit 1
    fi
    if [[ "$mode" == 0 ]]; then
        grep -Fq 'ldrh(g.R[5]+4)' "$p/out/NativeLocalThumbDispatch.java"
        grep -Fq 'switch(delta>>>1)' "$p/out/NativeLocalThumbDispatch.java"
    fi
    rm "$p/holdout.gba" "$p/holdout.elf" "$p/holdout.o"
    # JDK images may lack the old --release API stubs. No Java 9+ source
    # features or Android dependency are needed for this host fixture.
    if ! timeout 35 "${compiler[@]}" -source 8 -target 8 -d "$p/classes" \
            "$p/out/"*.java "$root/java/src/com/gba2apk/game/"*.java \
            "$root/java/tests/Headless.java" "$here/Width2Probe.java" > "$p/javac.log" 2>&1; then
        cat "$p/javac.log" >&2
        exit 1
    fi
    timeout 20 "$java" -Xmx128m -XX:ActiveProcessorCount=2 -cp "$p/classes" com.gba2apk.game.Width2Probe "$mode"
done
[[ ! -s "$d/runtime-empty" ]]
timeout 20 env -u GBA2APK_KEYS -u GBA2APK_RESUME -u GBA2APK_LOAD_SAVE -u GBA2APK_WRITE_SAVE \
    -u GBA2APK_SNAPSHOT_DIR -u GBA2APK_SNAPSHOT_FRAMES -u GBA2APK_COVERAGE_FILE -u GBA2APK_CAPTURE_DIR \
    "$java" -Xmx128m -XX:ActiveProcessorCount=2 -cp "$d/m0/classes" com.gba2apk.game.Headless \
    "$d/runtime-empty" --raw 1 "$d/final.ppm" > "$d/headless.log"
grep -E 'FRAME 1 ' "$d/headless.log"
echo "PASS actual bounded Thumb halfword dispatch against mGBA and a 0-byte detached Headless run"
