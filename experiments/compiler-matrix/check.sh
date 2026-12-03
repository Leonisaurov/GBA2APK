#!/usr/bin/env bash
# Pass explicit libLLVM libraries; never infer that an absent toolchain passed.
set -Eeuo pipefail
[[ $# -ge 1 ]] || { echo "Usage: $0 /path/to/libLLVM.so [...]" >&2; exit 2; }
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
a="${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}"
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
d="$(mktemp -d)"
trap 'rm -rf "$d"' EXIT
"${a}as" "$here/boot.s" -o "$d/boot.o"
for library in "$@"; do
    library="$(realpath -e "$library")"
    printf '\nLLVM library: %s\n' "$library"
    sha256sum "$library"
    for mode in arm thumb; do
        for opt in 0 2; do
            for kernel in copy branch; do
                p="$d/$mode-$opt-$kernel"
                mkdir -p "$p"
                export GBA2APK_REQUIRE_DETACHED=1
                printf '%s O%s %s\n' "$mode" "$opt" "$kernel"
                timeout 15 python3 "$here/emit-llvm.py" "$library" "$here/$kernel.ll" "$p/kernel.o" "$mode" "$opt"
                "${a}ld" -T "$here/layout.ld" "$d/boot.o" "$p/kernel.o" -o "$p/test.elf"
                "${a}objcopy" -O binary "$p/test.elf" "$p/test.gba"
                "${a}objcopy" -O binary --only-section=.text "$p/kernel.o" "$p/kernel.text"
                printf 'kernel .text: %s\n' "$(sha256sum "$p/kernel.text" | cut -d' ' -f1)"
                if ! timeout 20 node "$root/tools/recompiler.js" "$p/test.gba" 512 --java-dir "$p/gen" \
                    --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$p/audit.json" >"$p/translate.log" 2>&1; then
                    cat "$p/translate.log" >&2
                    exit 1
                fi
                if [[ -n "${MGBA_CORE:-}" ]]; then
                    timeout 15 python3 "$here/reference.py" "$MGBA_CORE" "$p/test.gba" "$kernel"
                fi
                rm "$p/test.gba"
                timeout 30 "${j}javac" --release 8 -d "$p/classes" "$p/gen/"*.java \
                    "$root/java/src/com/gba2apk/game/"*.java "$here/MatrixCopyProbe.java"
                timeout 20 "${j}java" -cp "$p/classes" com.gba2apk.game.MatrixCopyProbe "$kernel"
                rm -r "$p"
            done
        done
    done
done
