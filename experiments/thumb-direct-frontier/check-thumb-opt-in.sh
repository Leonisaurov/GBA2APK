#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
root=${GBA2APK_CHECKOUT:-$(cd "$here/../.." && pwd)}
: "${BASELINE_CHECKOUT:?Provide unchanged c56c89c checkout}"
p=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
work=$(mktemp -d);trap 'rm -rf "$work"' EXIT
for variant in positive low other-register; do
    dir="$work/$variant"; mkdir "$dir"; asm=()
    case "$variant" in low) asm=(--defsym LOW=1);; other-register) asm=(--defsym OTHER_REGISTER=1);; esac
    "${p}as" "${asm[@]}" "$here/thumb-reserve.s" -o "$dir/toy.o"
    "${p}ld" -Ttext=0x08000000 "$dir/toy.o" -o "$dir/toy.elf"
    "${p}objcopy" -O binary "$dir/toy.elf" "$dir/toy.gba"
    "${p}nm" -P --defined-only "$dir/toy.elf" > "$dir/symbols"
    args=("$dir/toy.gba" 32 --profile "$root/tools/profile-empty.json" --no-cartridge)
    for flag in off arm; do
        opts=(); [[ "$flag" != arm ]]||opts=(--reserve-direct-frontier)
        node "$BASELINE_CHECKOUT/tools/recompiler.js" "${args[@]}" "${opts[@]}" \
          --java-dir "$dir/base-$flag" --audit "$dir/base-$flag.json"
        node "$root/tools/recompiler.js" "${args[@]}" "${opts[@]}" \
          --java-dir "$dir/current-$flag" --audit "$dir/current-$flag.json"
        diff -r "$dir/base-$flag" "$dir/current-$flag"
        cmp "$dir/base-$flag.json" "$dir/current-$flag.json"
    done
    node "$root/tools/recompiler.js" "${args[@]}" --reserve-direct-frontier --reserve-direct-frontier-thumb \
      --java-dir "$dir/enabled" --audit "$dir/enabled.json"
    if [[ "$variant" == other-register ]]; then diff -r "$dir/current-arm" "$dir/enabled";fi
    node - "$dir" "$variant" <<'JS'
const a=require("node:assert/strict"),fs=require("node:fs"),[d,v]=process.argv.slice(2);
const s=Object.fromEntries(fs.readFileSync(d+"/symbols","utf8").trim().split(/\n/).map(l=>{
    const [k,_,addr]=l.trim().split(/\s+/);return [k,parseInt(addr,16)];
}));
const rom=fs.readFileSync(d+"/toy.gba");
const h=a=>rom.readUInt16LE(a-0x08000000);
const read=name=>require(d+"/"+name+".json");
const old=read("current-arm"),now=read("enabled"),r=now.boundedDirectFrontier;
a.equal(old.translatedBlocks,32);a.equal(now.translatedBlocks,32);a.equal(r.limit,32);
a.equal(r.reservedAttempts,4);a.deepEqual(old.boundedDirectFrontier.selected,[]);
const keys=dir=>[...fs.readFileSync(d+"/"+dir+"/JavaBlock0.java","utf8").matchAll(/^case 0x([0-9a-f]+):/mg)]
    .map(m=>parseInt(m[1],16));
const x=keys("current-arm"), y=keys("enabled");
a.equal(x.length,32);a.equal(y.length,32);
const gained=y.filter(k=>!x.includes(k)),lost=x.filter(k=>!y.includes(k));
const named=k=>s[k]|1;
const expected=v==="positive"?["cond_sibling","pair","leaf"]:v==="low"?["pair","leaf"]:[];
a.deepEqual(new Set(gained),new Set(expected.map(named)));
a.equal(lost.length,expected.length);
for(const e of r.selected){
    a.equal(e.kind,"thumb-encoded-target");a.ok(e.from&1);a.ok(e.key&1);a.ok(e.admitted);
    a.notEqual(e.key,named("paired_resume"));a.notEqual(e.key,(s.pair+2)|1);
    a.notEqual(e.key,named("thumb_entry")); // no reservation for crossing.
    if(e.key===named("leaf")){
        a.equal(e.site,s.pair);a.equal(h(e.site)&0xf800,0xf000);a.equal(h(e.site+2)&0xf800,0xf800);
    }else if(e.key===named("cond_sibling"))a.equal(h(e.site)&0xff00,0xd000);
    else a.equal(h(e.site)&0xf800,0xe000);
}
if(v==="other-register"){a.equal(r.selected.length,0);a.ok(y.includes(named("thumb_entry")));}
const hex=k=>"0x"+k.toString(16);
console.log(v+" "+JSON.stringify({gained:gained.map(hex),displaced:lost.map(hex),selected:r.selected.length}));
JS
    if [[ "$variant" == positive ]];then
        if node "$root/tools/recompiler.js" "${args[@]}" --reserve-direct-frontier-thumb \
            --java-dir "$dir/invalid" --audit "$dir/invalid.json" >"$dir/invalid.log" 2>&1;then
            echo "Thumb gate accepted without the base opt-in" >&2;exit 1
        fi
        grep -qF -- '--reserve-direct-frontier-thumb requiere --reserve-direct-frontier' "$dir/invalid.log"
        test ! -e "$dir/invalid/Program.java"
    fi
done
echo "PASS actual Thumb same-cap prioritization, split BL denial, veneer ingress control, unchanged existing modes"
