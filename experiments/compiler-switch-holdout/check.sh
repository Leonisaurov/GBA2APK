#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 2 || $# == 3 ]] || { echo "Usage: MGBA_CORE=... $0 ARM_GCC CLANG [ZIG]" >&2; exit 2; }
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
gcc="$(realpath -e "$(command -v -- "$1")")"
clang="$(realpath -e "$(command -v -- "$2")")"
variants=(gcc clang)
if [[ $# == 3 ]]; then
    zig="$(realpath -e "$(command -v -- "$3")")"
    variants+=(zig-small zig-fast)
fi
a="${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}"
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
: "${MGBA_CORE:?Set MGBA_CORE to a trusted mGBA libretro core}"
d="$(mktemp -d)"
trap 'rm -rf "$d"' EXIT
export GBA2APK_REQUIRE_DETACHED=1
bias="${GBA2APK_SWITCH_LABEL_BIAS:-0}"
[[ "$bias" == 0 || "$bias" == 33 ]] || { echo "Switch label bias must be 0 or 33" >&2; exit 2; }
if [[ "$bias" == 33 && $# == 3 ]]; then
    echo "The shifted-label holdout currently accepts GCC and Clang only" >&2
    exit 2
fi
"${a}as" --defsym "case_bias=$bias" "$here/boot.s" -o "$d/boot.o"
failed=0
total=0
for kind in "${variants[@]}"; do
    for mode in arm thumb; do
        total=$((total+1))
        p="$d/$kind-$mode"
        mkdir "$p"
        printf '\n=== %s %s (label bias %s) ===\n' "$kind" "$mode" "$bias"
        flags=(-DCASE_BIAS="$bias" -mcpu=arm7tdmi "-m$mode" -O2 -ffreestanding -fno-builtin
            -fno-unwind-tables -fno-asynchronous-unwind-tables)
        if [[ "$kind" == gcc ]]; then
            timeout 25 "$gcc" "${flags[@]}" -S "$here/kernel.c" -o "$p/kernel.s"
            "${a}as" "$p/kernel.s" -o "$p/kernel.o"
        elif [[ "$kind" == clang ]]; then
            timeout 25 "$clang" --target=arm-none-eabi "${flags[@]}" -c "$here/kernel.c" -o "$p/kernel.o"
        else
            opt=ReleaseSmall
            if [[ "$kind" == zig-fast ]]; then opt=ReleaseFast; fi
            timeout 40 "$zig" build-obj "$here/kernel.zig" -target "$mode-freestanding-eabi" \
                -mcpu=arm7tdmi -O "$opt" --cache-dir "$d/zig-cache" --global-cache-dir "$d/zig-global" \
                -femit-bin="$p/kernel.o"
        fi
        "${a}ld" -T "$here/../compiler-matrix/layout.ld" "$d/boot.o" "$p/kernel.o" -o "$p/test.elf"
        "${a}objcopy" -O binary "$p/test.elf" "$p/test.gba"
        sha256sum "$p/test.gba"
        "${a}objdump" -dr --disassemble=kernel "$p/test.elf"
        timeout 15 python3 "$here/oracle.py" "$MGBA_CORE" "$p/test.gba"
        if ! timeout 25 node "$root/tools/recompiler.js" "$p/test.gba" 512 --java-dir "$p/gen" \
            --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$p/audit.json" >"$p/translate.log" 2>&1; then
            cat "$p/translate.log" >&2
            failed=$((failed+1))
            continue
        fi
        rm "$p/test.gba"
        timeout 30 "${j}javac" --release 8 -d "$p/classes" "$p/gen/"*.java \
            "$root/java/src/com/gba2apk/game/"*.java "$here/SwitchProbe.java"
        if ! timeout 20 "${j}java" -cp "$p/classes" com.gba2apk.game.SwitchProbe; then
            failed=$((failed+1))
        fi
    done
done
printf 'Detached Java regressions: %d/%d failed\n' "$failed" "$total"
[[ "$failed" == 0 ]]
