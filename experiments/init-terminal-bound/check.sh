#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo 'Usage: check.sh MGBACORE' >&2;exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd); previous="$root/experiments/compiler-holdout-init-order"
temp=$(mktemp -d);trap 'rm -rf "$temp"' EXIT
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
j="${JAVA_HOME:+$JAVA_HOME/bin/}java"
"${a}as" "$previous/boot.s" -o "$temp/boot.o"
for n in 0 1;do
 "${a}as" --defsym "TERMINAL_CALLBACK=$n" "$here/guest.s" -o "$temp/guest.o"
 "${a}ld" -s -T "$here/layout.ld" "$temp/boot.o" "$temp/guest.o" -o "$temp/guest.elf"
 "${a}objcopy" -O binary "$temp/guest.elf" "$temp/guest.gba"
 rm "$temp/guest.elf"
 expected=ordinary; [[ $n == 0 ]] || expected=terminal
 timeout 15 python3 "$here/reference.py" "$1" "$temp/guest.gba" 1 "$expected"
 node - "$previous" "$temp/guest.gba" "$n" <<'NODE'
const fs=require("node:fs"),assert=require("node:assert/strict");
const [source,file,n]=process.argv.slice(2),rom=fs.readFileSync(file),p=require(source+"/rom-root").discover(rom);
if(n==="1"){
    assert.equal(p.length,0,"nonreturning callback must not inherit the returning plan");
    console.log("PASS linked nonreturning callback refused");
}else{
    assert.equal(p.length,2);
    assert.ok(p.every(x=>x.rows.length===2));
    const terminal=p.map(x=>rom.readUInt32LE(x.hi-0x08000000));
    assert.equal(terminal[0],terminal[1]);
    assert.ok(terminal[0]&1);
    assert.ok(p.every(x=>!x.rows.includes(terminal[0])));
    console.log("PASS valid one-past-end target is outside both windows");
}
NODE
 if [[ $n == 0 ]];then cp "$temp/guest.gba" "$temp/positive.gba";fi
done
read -ra probe <<<"$(node - "$previous" "$temp/positive.gba" <<'NODE'
const fs=require("node:fs"),p=require(process.argv[2]+"/rom-root").discover(fs.readFileSync(process.argv[3]))[0];
console.log(p.compare|1,p.cur,p.endReg,p.lo,p.hi,p.reg);
NODE
)"
timeout 15 node --max-old-space-size=256 "$previous/run-opt-in.js" "$temp/positive.gba" --rom-root 125 \
   --java-dir "$temp/gen" --profile "$root/tools/profile-empty.json" --no-cartridge
rm "$temp/"*.gba
timeout 20 "$j" -Xmx256m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 \
   -d "$temp/classes" "$temp/gen/"*.java "$root"/java/src/com/gba2apk/game/*.java "$previous/OptProbe.java"
timeout 10 "$j" -Xmx128m -cp "$temp/classes" com.gba2apk.game.OptProbe "${probe[@]}"
