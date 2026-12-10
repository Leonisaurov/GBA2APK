#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 3 ]] || { echo 'Usage: check.sh ARM_GCC CLANG MGBACORE' >&2;exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
p=$(mktemp -d);trap 'rm -rf "$p"' EXIT
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
j="${JAVA_HOME:+$JAVA_HOME/bin/}java"
flags=(-mcpu=arm7tdmi -mthumb -Os -ffreestanding -fno-builtin)
"$1" --version|sed -n '1p';"$2" --version|sed -n '1p'
"${a}as" "$here/boot.s" -o "$p/boot.o"
timeout 15 "$1" "${flags[@]}" -S "$here/init.c" -o "$p/gcc.s"
"${a}as" "$p/gcc.s" -o "$p/gcc.o"
timeout 15 "$2" --target=arm-none-eabi "${flags[@]}" -c "$here/init.c" -o "$p/clang.o"
for t in gcc clang;do
 "${a}ld" -T "$here/layout.ld" "$p/boot.o" "$p/$t.o" -o "$p/$t.elf"
 "${a}objcopy" -O binary "$p/$t.elf" "$p/$t.gba"
 timeout 15 python3 "$here/reference.py" "$3" "$p/$t.gba" 1
 node - "$root" "$p/$t.gba" <<'NODE'
const rom=require("node:fs").readFileSync(process.argv[3]);
const p=require(process.argv[2]+"/tools/thumb-callback-catalog").initArrayCallbacks(rom);
console.log("Catalog:",p.sites.size,"sites;",p.banks.size,"tables;",p.targets.size,"targets");
NODE
 timeout 15 node --max-old-space-size=256 "$root/tools/recompiler.js" "$p/$t.gba" 125 --java-dir "$p/gen" \
    --profile "$root/tools/profile-empty.json" --no-cartridge
 rm "$p/$t.gba"
 timeout 20 "$j" -Xmx256m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 \
    -d "$p/classes" "$p/gen/"*.java "$root"/java/src/com/gba2apk/game/*.java "$here/Probe.java"
 timeout 10 "$j" -Xmx128m -cp "$p/classes" com.gba2apk.game.Probe
 rm -r "$p/gen" "$p/classes"
done
