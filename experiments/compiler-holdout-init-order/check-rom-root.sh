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
node - "$root" "$p/original.gba" <<'NODE'
const assert=require("node:assert/strict"),fs=require("node:fs"),[root,file]=process.argv.slice(2);
const rom=fs.readFileSync(file),prove=require(root+"/tools/constructor-walker-cfg").prove,p=prove(rom);
assert.ok(p.ok,"Clang local CFG should admit its balanced frame");
const bad=Buffer.from(rom);
bad.writeUInt16LE(0xb082,p.start+4);
assert.equal(prove(bad).ok,false,"a stack reservation without a paired release must fail");
NODE
timeout 15 node --max-old-space-size=256 "$root/tools/recompiler.js" "$p/original.gba" 125 --java-dir "$p/gen" \
    --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$p/audit.json" --rooted-init-walkers
node -e 'const p=require(process.argv[1]).rootedInitWalkers;if(!p.recognized||p.sites.length!==2||p.sites.some(s=>!s.emitted))process.exit(1)' "$p/audit.json"
rm "$p/original.gba"
timeout 20 "$j" -Xmx256m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 \
    -d "$p/classes" "$p/gen/"*.java "$root"/java/src/com/gba2apk/game/*.java "$here/OptProbe.java"
timeout 10 "$j" -Xmx128m -cp "$p/classes" com.gba2apk.game.OptProbe "${probe[@]}" --check-ime
