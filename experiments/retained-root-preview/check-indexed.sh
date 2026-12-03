#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "$0")" && pwd)
root=$(realpath "${GBA2APK_ROOT:-$self/../..}")
d=$(mktemp -d "$1/retained-indexed-preview.XXXXXX");trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
mkdir "$d/tools"
for f in "$root/tools/"*; do
 [[ ${f##*/} == recompiler.js || ${f##*/} == generated ]] || ln -s "$f" "$d/tools/"
done
cp "$self/plan.js" "$d/tools/retained-preview-plan.js"
cp "$self/indexed-plan.js" "$d/tools/retained-indexed-plan.js"
ln -s "$root/experiments/retained-scheduler-inspector/inspect.js" "$d/tools/retained-inspector.js"
node "$self/overlay.js" "$root/tools/recompiler.js" "$d/tools/recompiler.js"
for n in a b neighbor; do
 layout=0; delta=0
 [[ $n != b ]] || layout=1
 [[ $n != neighbor ]] || delta=1
 "${arm}as" --defsym "layout=$layout" --defsym "neighbor=$delta" "$self/indexed.s" -o "$d/$n.o"
 "${arm}ld" -Ttext 0x08000000 "$d/$n.o" -o "$d/$n.elf"
 "${arm}objcopy" -O binary "$d/$n.elf" "$d/$n.gba"
 "${arm}nm" "$d/$n.elf" >"$d/$n.symbols"
 args=("$d/$n.gba" 4 --profile "$root/tools/profile-empty.json" --no-cartridge)
 node "$root/tools/recompiler.js" "${args[@]}" --java-dir "$d/$n-plain" --audit "$d/$n-plain.json"
 node "$d/tools/recompiler.js" "${args[@]}" --java-dir "$d/$n-default" --audit "$d/$n-default.json"
 diff -qr "$d/$n-plain" "$d/$n-default";cmp "$d/$n-plain.json" "$d/$n-default.json"
 node "$d/tools/recompiler.js" "${args[@]}" --experimental-retained-preview \
  --java-dir "$d/$n-quarantined" --audit "$d/$n-preview.json"
 rm -- "$d/$n-quarantined/"*.java; rmdir -- "$d/$n-quarantined"
done
node - "$d" <<'JS'
const a=require('node:assert/strict'),fs=require('node:fs'),d=process.argv[2];
const audit=n=>require(d+'/'+n+'-preview.json');
for(const [n,index,stride,fieldOffset] of [['a',2,20,8],['b',3,36,24]]){
 const entry=parseInt(fs.readFileSync(d+'/'+n+'.symbols','utf8').match(/^([0-9a-f]+) T worker$/m)?.[1],16)|1;
 const r=audit(n).retainedTranslationPreview;
 a.equal(audit(n).budget,4);
 a.deepEqual(r.roots,[entry]);a.deepEqual(r.entryKeys,[entry]);
 a.deepEqual(r.references,[{target:entry,roles:{publication:'word-store',ownerReference:'exact-row-binding',
   slotReference:'indexed-word-load',use:'thumb-bx',index,stride,fieldOffset}}]);
 const baseline=new Set(fs.readdirSync(d+'/'+n+'-plain').filter(f=>/^JavaBlock[0-9]+\.java$/.test(f))
    .flatMap(f=>[...fs.readFileSync(d+'/'+n+'-plain/'+f,'utf8').matchAll(/^case 0x([0-9a-f]+):/gm)].map(m=>parseInt(m[1],16))));
 const preview=new Set(r.emittedKeys);
 a.equal(baseline.size,4);a.equal(preview.size,4);
 a.deepEqual([...preview].filter(x=>!baseline.has(x)),[entry]);
 a.equal([...baseline].filter(x=>!preview.has(x)).length,1);
}
const neg=audit('neighbor').retainedTranslationPreview;
a.deepEqual(neg.roots,[]);a.deepEqual(neg.references,[]);a.deepEqual(neg.entryKeys,[]);
console.log('PASS indexed nonzero fields on 2 relocated layouts at cap4; identical neighbor value refused; defaults exact');
JS
