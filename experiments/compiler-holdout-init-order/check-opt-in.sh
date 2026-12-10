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
 read -ra hints <<<"$("${a}nm" -n "$p/$t.elf"|awk '/ run_init$| pre_begin$/{printf "0x%s ",$1}')"
 node "$here/check-matcher.js" "$p/$t.gba" "${hints[@]}"
 timeout 15 node --max-old-space-size=256 "$here/run-opt-in.js" "$p/$t.gba" "${hints[@]}" 125 --java-dir "$p/gen" \
    --profile "$root/tools/profile-empty.json" --no-cartridge
 read -ra probe <<<"$(node - "$here" "$p/$t.gba" "${hints[@]}" <<'NODE'
const fs=require("node:fs"),[here,p,a,b]=process.argv.slice(2),plan=require(here+"/unsigned-walker").inspect(fs.readFileSync(p),Number(a)-0x08000000,Number(b)-0x08000000)[0];
console.log((plan.cur===5?plan.site:plan.compare)|1,plan.cur,plan.endReg,plan.lo,plan.hi,plan.reg);
NODE
 )"
 rm "$p/$t.gba"
 timeout 20 "$j" -Xmx256m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 \
    -d "$p/classes" "$p/gen/"*.java "$root"/java/src/com/gba2apk/game/*.java "$here/OptProbe.java"
 timeout 10 "$j" -Xmx128m -cp "$p/classes" com.gba2apk.game.OptProbe "${probe[@]}"
 rm -r "$p/gen" "$p/classes"
done
