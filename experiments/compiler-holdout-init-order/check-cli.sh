#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
dir=$(mktemp -d "${1:-${TMPDIR:-/tmp}}/constructor-cli.XXXXXX")
trap 'rm -rf "$dir"' EXIT
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
j="${JAVA_HOME:+$JAVA_HOME/bin/}java"
emit(){
    node "$root/tools/recompiler.js" "$dir/$1.gba" 125 --java-dir "$dir/$1" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$dir/$1.json" "${@:2}"
}
"${a}as" "$here/boot.s" -o "$dir/boot.o"
for n in 0 1; do
    "${a}as" --defsym "TERMINAL_CALLBACK=$n" "$root/experiments/init-terminal-bound/guest.s" -o "$dir/guest.o"
    "${a}ld" -s -T "$root/experiments/init-terminal-bound/layout.ld" "$dir/boot.o" "$dir/guest.o" -o "$dir/$n.elf"
    "${a}objcopy" -O binary "$dir/$n.elf" "$dir/$n.gba"
    rm "$dir/$n.elf"
done
node "$root/experiments/init-local-ingress/check.js" "$dir/0.gba"
cp "$dir/0.gba" "$dir/default.gba"
emit default
emit 0 --rooted-init-walkers
emit 1 --rooted-init-walkers
read -ra probe <<<"$(node - "$root" "$dir" <<'NODE'
const assert=require("node:assert/strict"),fs=require("node:fs"),[root,d]=process.argv.slice(2);
const good=require(d+"/0.json").rootedInitWalkers,bad=require(d+"/1.json").rootedInitWalkers;
assert.equal(good.recognized,true);
assert.deepEqual(good.sites.map(x=>[x.slots,x.emitted,x.emittedCallbacks]),[[2,true,2],[2,true,2]]);
assert.equal(bad.recognized,false);assert.deepEqual(bad.sites,[]);
assert.equal(require(d+"/default.json").rootedInitWalkers,undefined);
const p=require(root+"/tools/constructor-walker-cfg").prove(fs.readFileSync(d+"/0.gba")).plans[0];
console.log(p.compare|1,p.cur,p.endReg,p.lo,p.hi,p.reg);
NODE
)"
rm "$dir/"*.gba
timeout 30 "$j" -Xmx256m -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 \
    -d "$dir/classes" "$dir/0/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/OptProbe.java"
timeout 10 "$j" -Xmx128m -cp "$dir/classes" com.gba2apk.game.OptProbe "${probe[@]}" --check-ime
