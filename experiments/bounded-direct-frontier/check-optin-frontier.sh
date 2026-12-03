#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
root=${GBA2APK_CHECKOUT:-$(cd "$here/../.." && pwd)}
: "${BASELINE_CHECKOUT:?Provide unchanged 5e6aa5d baseline checkout}"
p=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
work=$(mktemp -d);trap 'rm -rf "$work"' EXIT
source_s="$root/experiments/bounded-direct-frontier/real-frontier.s"
assemble() {
    "${p}as" "$1" -o "$work/toy.o"
    "${p}ld" -Ttext=0x08000000 "$work/toy.o" -o "$work/toy.elf"
    "${p}objcopy" -O binary "$work/toy.elf" "$2"
}
assemble "$source_s" "$work/arm.gba"
"${p}nm" -P --defined-only "$work/toy.elf" > "$work/symbols"
cat > "$work/thumb.s" <<'ASM'
.syntax unified
.cpu arm7tdmi
.arm
.section .text
.global _start
_start:
 b boot
.space 0xae
.byte 0x96
.org 0xc0
boot:
 ldr r12,[pc]
 bx r12
 .word thumb_entry+1
.thumb
thumb_entry:
.rept 24
 .hword 0xe7ff
.endr
 b .
ASM
assemble "$work/thumb.s" "$work/thumb.gba"
for mode in arm thumb; do
    dir="$work/$mode";mkdir "$dir"
    args=("$work/$mode.gba" 16 --profile "$root/tools/profile-empty.json" --no-cartridge)
    node "$BASELINE_CHECKOUT/tools/recompiler.js" "${args[@]}" --java-dir "$dir/default" --audit "$dir/default.json"
    node "$root/tools/recompiler.js" "${args[@]}" --java-dir "$dir/disabled" --audit "$dir/disabled.json"
    node "$root/tools/recompiler.js" "${args[@]}" --java-dir "$dir/no-audit"
    node "$root/tools/recompiler.js" "${args[@]}" --reserve-direct-frontier --java-dir "$dir/on" --audit "$dir/on.json"
    diff -r "$dir/default" "$dir/disabled"
    diff -r "$dir/default" "$dir/no-audit"
    cmp "$dir/default.json" "$dir/disabled.json"
    node "$here/compare-dispatch-keys.js" "$dir/default" "$dir/default.json" "$dir/on" "$dir/on.json" > "$dir/diff.json"
    node - "$dir" "$mode" "$work/symbols" <<'JS'
const a=require("node:assert/strict"),fs=require("node:fs"),[d,mode,symbols]=process.argv.slice(2);
const read=name=>require(d+"/"+name+".json"),x=read("on"),prev=read("default");
a.ok(!prev.boundedDirectFrontier);a.equal(x.translatedBlocks,16);a.equal(prev.translatedBlocks,16);
const r=x.boundedDirectFrontier;
a.equal(r.initialBlocks,0);a.equal(r.usedBlocks,16);a.equal(r.limit,16);
a.equal(r.reservedAttempts,2);a.equal(r.counterfactualDisplacements,null);
const keys=where=>[...fs.readFileSync(d+"/"+where+"/JavaBlock0.java","utf8")
    .matchAll(/^case 0x([0-9a-f]+):/mg)].map(m=>parseInt(m[1],16));
const old=keys("default"),cur=keys("on"),diff=read("diff");
const gained=cur.filter(k=>!old.includes(k)),displaced=old.filter(k=>!cur.includes(k));
a.deepEqual(new Set(gained),new Set(diff.gained.map(x=>Number(x.key))));
a.deepEqual(new Set(displaced),new Set(diff.displaced.map(x=>Number(x.key))));
if(mode==="arm"){
    const s=Object.fromEntries(fs.readFileSync(symbols,"utf8").trim().split(/\n/).map(l=>{
        const [k,_,addr]=l.trim().split(/\s+/);return [k,parseInt(addr,16)];
    }));
    a.deepEqual(new Set(gained),new Set([s.resume,s.not_a_return]));
    a.deepEqual(new Set(displaced),new Set([s.deep_12,s.deep_13]));
    a.deepEqual(r.selected.map(e=>e.kind),["encoded-target","potential-link-return"]);
    a.equal(r.selected[1].site+4,r.selected[1].key);
    a.ok(r.selected.every(e=>e.admitted&&!(e.key&3)&&!(e.from&3)));
}else{
    a.deepEqual(gained,[]);a.deepEqual(displaced,[]);
    a.deepEqual(r.selected,[]);
    a.ok(cur.some(k=>k&1),"control actually emits Thumb blocks");
}
console.log(mode+" "+JSON.stringify({gained,displaced}));
JS
done
diff -r "$work/thumb/default" "$work/thumb/on"
profile="$work/nonempty.json"
printf '{"seeds":["0x80000c0"],"relocations":[]}\n' > "$profile"
for deny in no-audit profile;do
    flags=(--profile "$root/tools/profile-empty.json")
    [[ "$deny" != profile ]]||flags=(--profile "$profile" --audit "$work/denied.json")
    if node "$root/tools/recompiler.js" "$work/arm.gba" 16 --no-cartridge --reserve-direct-frontier \
        "${flags[@]}" --java-dir "$work/deny-$deny" > "$work/deny-$deny.log" 2>&1;then
        echo "unexpectedly accepted $deny" >&2;exit 1
    fi
    grep -Fq -- '--reserve-direct-frontier requiere' "$work/deny-$deny.log"
    test ! -e "$work/deny-$deny/Program.java"
done
test ! -e "$work/denied.json"
small=("$work/arm.gba" 7 --profile "$root/tools/profile-empty.json" --no-cartridge)
node "$root/tools/recompiler.js" "${small[@]}" --reserve-direct-frontier --java-dir "$work/small-on" --audit "$work/small.json"
node "$root/tools/recompiler.js" "${small[@]}" --java-dir "$work/small-off"
diff -r "$work/small-on" "$work/small-off"
node -e 'require("node:assert/strict").equal(require(process.argv[1]).boundedDirectFrontier.status,"no-reservable-capacity")' "$work/small.json"
echo "PASS real opt-in scheduling, disabled parity, empty profile, ARM-only and unchanged small limit"
