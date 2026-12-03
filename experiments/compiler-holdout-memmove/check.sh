#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 4 ]] || { echo 'Usage: check.sh ARM_GCC CLANG ZIG MGBACORE' >&2;exit 2; }
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../.." && pwd)"
gcc="$(realpath -e "$1")"; clang="$(realpath -e "$2")"; zig="$(realpath -e "$3")"; mgba="$(realpath -e "$4")"
d="$(mktemp -d)"; trap 'rm -rf "$d"' EXIT
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j="${JAVA_HOME:+$JAVA_HOME/bin/}"
sha256sum "$gcc" "$clang" "$zig" "$mgba"
"$gcc" --version|sed -n '1p'; "$clang" --version|sed -n '1p'; "$zig" version
"${a}as" "$here/boot.s" -o "$d/boot.o"
for tool in gcc clang zig;do for isa in arm thumb;do
 p="$d/$tool-$isa"; mkdir -p "$p"; printf '\n%s %s\n' "$tool" "$isa"
 flags=(-mcpu=arm7tdmi -m"$isa" -Os -ffreestanding -fno-builtin -fno-strict-aliasing)
 case "$tool" in
 gcc) timeout 15 "$gcc" "${flags[@]}" -S "$here/overlap.c" -o "$p/kernel.s"; "${a}as" "$p/kernel.s" -o "$p/kernel.o";;
 clang) timeout 15 "$clang" --target=arm-none-eabi "${flags[@]}" -c "$here/overlap.c" -o "$p/kernel.o";;
 zig) timeout 40 "$zig" build-obj -target "$isa-freestanding-eabi" -mcpu arm7tdmi -O ReleaseSmall -fno-stack-protector --cache-dir "$d/cache" --global-cache-dir "$d/global" -femit-bin="$p/kernel.o" "$here/overlap.zig";;
 esac
 "${a}ld" -T "$here/layout.ld" "$d/boot.o" "$p/kernel.o" -o "$p/test.elf"
 "${a}objcopy" -O binary "$p/test.elf" "$p/test.gba"
 "${a}objcopy" -O binary --only-section=.text "$p/kernel.o" "$p/kernel.text"
 sha256sum "$p/kernel.text"
 # Semantic parity after enough guest time: do not require terminal
 # throughput at identical raw video frames across timing models.
 timeout 15 python "$here/reference.py" "$mgba" "$p/test.gba" 2
 timeout 20 node "$root/tools/recompiler.js" "$p/test.gba" 512 --java-dir "$p/gen" --profile "$root/tools/profile-empty.json" --no-cartridge
 rm "$p/test.gba"
 timeout 25 "${j}javac" --release 8 -d "$p/classes" "$p/gen/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/MemmoveProbe.java"
 timeout 10 "${j}java" -cp "$p/classes" com.gba2apk.game.MemmoveProbe
done;done
