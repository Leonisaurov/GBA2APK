#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
: "${ARM_PREFIX:?arm-none-eabi- tool prefix}" "${MGBA_SRC:?mGBA source dir}" "${MGBA_BUILD:?linked mGBA build}"
t=$(mktemp -d); trap 'rm -rf -- "$t"' EXIT
cc -O2 -I"$MGBA_BUILD/include" -I"$MGBA_SRC/include" "$here/reference.c" "$MGBA_BUILD/libmgba.a" -lm -pthread -o "$t/native"
for layout in 0 1; do for thumb in 0 1; do for invalid in 0 1 2 3 4 5 6 7; do
    d="$t/$layout-$thumb-$invalid"; mkdir -p "$d/classes"
    python3 "$here/fixture.py" "$thumb" "$layout" "$invalid" >"$d/boot.s"
    "${ARM_PREFIX}as" "$d/boot.s" -o "$d/boot.o" 2>"$d/as.log" || { cat "$d/as.log"; exit 1; }
    "${ARM_PREFIX}ld" -T "$repo/experiments/compiler-holdout-memmove/layout.ld" "$d/boot.o" -o "$d/test.elf"
    "${ARM_PREFIX}objcopy" -O binary "$d/test.elf" "$d/test.gba"
    sink=$(printf '0x%x' "$((0x02000400+0x2000*layout))")
    if [[ $invalid != 3 ]]; then
       read -r a b native_mode < <(python3 "$here/fixture.py" "$thumb" "$layout" "$invalid" args)
       "$t/native" "$d/test.gba" "$a" "$b" "$native_mode" >"$d/native"
    fi
    cd "$repo"
    node tools/recompiler.js "$d/test.gba" 1024 --java-dir "$d/java" --profile tools/profile-empty.json \
        --no-cartridge --audit "$d/audit.json" >"$d/compile.log" 2>&1 || { tail -80 "$d/compile.log"; exit 1; }
    rm -f -- "$d/test.gba" "$d/test.elf" "$d/boot.o"
    java -XX:-UsePerfData -Xmx320m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main \
        -source 8 -target 8 -d "$d/classes" "$d/java/"*.java "$repo/java/src/com/gba2apk/game/"*.java "$here/Probe.java" \
        >"$d/javac.log" 2>&1 || { tail -80 "$d/javac.log"; exit 1; }
    GBA2APK_REQUIRE_DETACHED=1 java -XX:-UsePerfData -cp "$d/classes" com.gba2apk.game.MathBiosProbe \
        "$sink" "$thumb" "$layout" "$invalid" >"$d/java.out"
    if [[ $invalid != 3 ]]; then
        test "$(wc -l <"$d/native")" = 1
        diff -u <(cut -d" " -f1,2,4 "$d/native") <(cut -d" " -f1,2,4 "$d/java.out")
    else grep -Fxq ATOMIC_BIOS_DIVZERO_REFUSAL "$d/java.out"; fi
done; done; done
echo 'PASS 28 independent BIOS division cases matched, 4 out-of-contract divide-by-zero refusals'
