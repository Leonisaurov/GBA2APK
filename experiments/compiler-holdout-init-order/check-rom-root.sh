#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 2 ]] || { echo 'Usage: check-rom-root.sh CLANG MGBACORE' >&2;exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
p=$(mktemp -d);trap 'rm -rf "$p"' EXIT
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
j="${JAVA_HOME:+$JAVA_HOME/bin/}java"
"${a}as" "$here/boot.s" -o "$p/boot.o"
timeout 15 "$1" --target=arm-none-eabi -mcpu=arm7tdmi -mthumb -Os -ffreestanding -fno-builtin -c "$here/init.c" -o "$p/c.o"
"${a}ld" -s -T "$here/reversed-layout.ld" "$p/boot.o" "$p/c.o" -o "$p/original.elf"
"${a}objcopy" -O binary "$p/original.elf" "$p/original.gba"
rm "$p/original.elf"
read -ra probe <<<"$(node "$here/check-rom-root.js" "$p/original.gba")"
timeout 15 python3 "$here/reference.py" "$2" "$p/original.gba" 1
timeout 15 node --max-old-space-size=256 "$here/run-opt-in.js" "$p/original.gba" --rom-root 125 --java-dir "$p/gen" \
    --profile "$root/tools/profile-empty.json" --no-cartridge
rm "$p/original.gba"
timeout 20 "$j" -Xmx256m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 \
    -d "$p/classes" "$p/gen/"*.java "$root"/java/src/com/gba2apk/game/*.java "$here/OptProbe.java"
timeout 10 "$j" -Xmx128m -cp "$p/classes" com.gba2apk.game.OptProbe "${probe[@]}"
