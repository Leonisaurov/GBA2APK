#!/usr/bin/env bash
# Pass explicit libLLVM libraries; never infer that an absent toolchain passed.
set -Eeuo pipefail
[[ $# -ge 1 ]] || { echo "Usage: $0 libLLVM.so [...] | {--gcc|--clang|--zig} COMPILER ..." >&2; exit 2; }
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
a="${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}"
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
d="$(mktemp -d)"
trap 'rm -rf "$d"' EXIT
"${a}as" "$here/boot.s" -o "$d/boot.o"
while (( $# )); do
    case "$1" in
        --gcc|--clang|--zig)
            frontend="${1#--}"
            [[ $# -ge 2 ]] || { echo "$1 needs an executable" >&2; exit 2; }
            tool="$(command -v -- "$2")"
            shift 2
            ;;
        --*) echo "Unrecognized option $1" >&2; exit 2 ;;
        *) frontend=llvm; tool="$1"; shift ;;
    esac
    tool="$(realpath -e "$tool")"
    printf '\nToolchain: %s (%s)\n' "$frontend" "$tool"
    sha256sum "$tool"
    case "$frontend" in
        zig) "$tool" version ;;
        gcc|clang) "$tool" --version ;;
    esac
    for mode in arm thumb; do
        for opt in 0 2; do
            for kernel in copy branch; do
                p="$d/$mode-$opt-$kernel"
                mkdir -p "$p"
                export GBA2APK_REQUIRE_DETACHED=1
                printf '%s %s variant=%s %s\n' "$frontend" "$mode" "$opt" "$kernel"
                case "$frontend" in
                    llvm)
                        timeout 15 python3 "$here/emit-llvm.py" "$tool" "$here/$kernel.ll" "$p/kernel.o" "$mode" "$opt"
                        ;;
                    gcc|clang)
                        args=()
                        if [[ "$frontend" == clang ]]; then args+=(--target=arm-none-eabi); fi
                        if [[ "$kernel" == branch ]]; then args+=(-DMATRIX_BRANCH); fi
                        flags=(-ffreestanding -fno-builtin -fno-stack-protector -fno-unwind-tables
                            -fno-asynchronous-unwind-tables)
                        if [[ "$frontend" == gcc ]]; then
                            # Use the selected cross assembler, not GCC's host-default 'as'.
                            timeout 25 "$tool" "${args[@]}" -mcpu=arm7tdmi "-m$mode" "-O$opt" \
                                "${flags[@]}" -S "$here/kernel.c" -o "$p/kernel.s"
                            "${a}as" "$p/kernel.s" -o "$p/kernel.o"
                        else
                            timeout 25 "$tool" "${args[@]}" -mcpu=arm7tdmi "-m$mode" "-O$opt" \
                                "${flags[@]}" -c "$here/kernel.c" -o "$p/kernel.o"
                        fi
                        ;;
                    zig)
                        if [[ "$opt" == 0 ]]; then zigopt=ReleaseSmall; else zigopt=ReleaseFast; fi
                        echo "Zig optimization: $zigopt"
                        if [[ "$kernel" == branch ]]; then bool=true; else bool=false; fi
                        printf 'pub const branch = %s;\n' "$bool" >"$p/options.zig"
                        timeout 40 "$tool" build-obj -target "$mode-freestanding-eabi" -mcpu=arm7tdmi \
                            -O "$zigopt" --dep matrix_options -Mroot="$here/kernel.zig" \
                            -Mmatrix_options="$p/options.zig" -femit-bin="$p/kernel.o" \
                            --cache-dir "$d/zig-cache" --global-cache-dir "$d/zig-global"
                        ;;
                esac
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
