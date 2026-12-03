#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
root=${GBA2APK_CHECKOUT:-$(cd "$here/../.." && pwd)}
: "${BASELINE_CHECKOUT:?Provide unchanged 9686dce checkout}"
p=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-};java=${JAVA:-java}
if command -v "${JAVAC:-javac}" >/dev/null;then cc=("${JAVAC:-javac}" -J-Xmx384m)
else cc=("$java" -Xmx384m -m jdk.compiler/com.sun.tools.javac.Main)
fi
work=$(mktemp -d);trap 'rm -rf "$work"' EXIT
for mode in false true hole reset; do
    d="$work/$mode";mkdir "$d";asm=()
    case "$mode" in false) asm=(--defsym FALSE=1);; hole) asm=(--defsym HOLE=1);; reset) asm=(--defsym RESET=1);; esac
    "${p}as" "${asm[@]}" "$here/arm-cpuset-return.s" -o "$d/toy.o"
    "${p}ld" -Ttext=0x08000000 "$d/toy.o" -o "$d/toy.elf"
    "${p}objcopy" -O binary "$d/toy.elf" "$d/toy.gba"
    "${p}nm" -P --defined-only "$d/toy.elf" > "$d/symbols"
    plain=("$d/toy.gba" 24 --profile "$root/tools/profile-empty.json" --no-cartridge)
    flags=(--reserve-direct-frontier --reserve-direct-frontier-thumb)
    node "$BASELINE_CHECKOUT/tools/recompiler.js" "${plain[@]}" "${flags[@]}" --java-dir "$d/historical" --audit "$d/historical.json"
    node "$root/tools/recompiler.js" "${plain[@]}" "${flags[@]}" --java-dir "$d/baseline" --audit "$d/baseline.json"
    cmp "$d/historical.json" "$d/baseline.json"
    diff -r "$d/historical" "$d/baseline"
    node "$root/tools/recompiler.js" "${plain[@]}" "${flags[@]}" --reserve-direct-frontier-cpuset \
        --java-dir "$d/proof" --audit "$d/proof.json"
    node - "$d" "$mode" <<'JS'
const a=require("node:assert/strict"),fs=require("node:fs"),[d,mode]=process.argv.slice(2);
const named=Object.fromEntries(fs.readFileSync(d+"/symbols","utf8").trim().split(/\n/).map(s=>{
    const [k,_,v]=s.trim().split(/\s+/);return [k,parseInt(v,16)];
}));
const read=name=>require(d+"/"+name+".json"),b=read("baseline"),after=read("proof"),r=after.boundedDirectFrontier;
a.equal(b.translatedBlocks,24);a.equal(after.translatedBlocks,24);a.equal(r.limit,24);
a.deepEqual(b.boundedDirectFrontier.selected,[]);
const keys=dir=>[...fs.readFileSync(d+"/"+dir+"/JavaBlock0.java","utf8").matchAll(/^case 0x([0-9a-f]+):/mg)]
    .map(x=>parseInt(x[1],16));
const current=keys("proof"),old=keys("baseline"),gained=current.filter(k=>!old.includes(k)),lost=old.filter(k=>!current.includes(k));
if(mode==="false"||mode==="true"){
    const ev=r.potentialCpuSetContinuations[0];
    a.equal(r.potentialCpuSetContinuations.length,1);
    a.equal(ev.kind,mode==="false"?"cpuset-predicate-false":"cpuset-materialized-ewram-word-copy");
    a.equal(ev.words,mode==="true"?4:undefined);
    a.equal(ev.site+4,ev.to);a.equal(ev.to,named.continuation);
    a.ok(r.selected.every(x=>x.key!==ev.to&&x.kind==="thumb-encoded-target"));
    a.equal(gained.length,2);a.equal(lost.length,2);a.ok(gained.includes(named.useful|1));
}else{
    a.deepEqual(r.potentialCpuSetContinuations,[]);a.deepEqual(r.selected,[]);
    a.deepEqual(gained,[]);a.deepEqual(lost,[]);
}
console.log(mode+" "+JSON.stringify({gained,lost,evidence:r.potentialCpuSetContinuations}));
JS
    if [[ "$mode" == false || "$mode" == true ]];then
        rm "$d/toy.gba" "$d/toy.elf"
        "${cc[@]}" -source 8 -target 8 -d "$d/classes" "$d/proof/"*.java \
            "$root/java/src/com/gba2apk/game/"*.java "$here/CpuSetFrontierProbe.java"
        "$java" -Xmx128m -XX:ActiveProcessorCount=2 -cp "$d/classes" com.gba2apk.game.CpuSetFrontierProbe "$mode"
    fi
done
