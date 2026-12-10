#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "$0")" && pwd)
root=$(realpath "${GBA2APK_ROOT:-$self/../..}")
d=$(mktemp -d "$1/retained-preview.XXXXXX");trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
mkdir "$d/tools"
for f in "$root/tools/"*; do
 [[ ${f##*/} == recompiler.js || ${f##*/} == generated ]] || ln -s "$f" "$d/tools/"
done
# Copy to isolate relative require resolution rather than letting Node follow the planner symlink.
cp "$self/plan.js" "$d/tools/retained-preview-plan.js"
cp "$self/indexed-plan.js" "$d/tools/retained-indexed-plan.js"
ln -s "$root/experiments/retained-scheduler-inspector/inspect.js" "$d/tools/retained-inspector.js"
node "$self/overlay.js" "$root/tools/recompiler.js" "$d/tools/recompiler.js"
python3 - "$root/experiments/retained-scheduler-aot/guest.s" "$d" <<'PY'
from pathlib import Path
import sys
src=Path(sys.argv[1]).read_text()
p=src.index(' ldr r2,[r4]\n',src.index('separator:'))
clean=src[:p]+' b schedule\n'+src[src.index('schedule:\n',p):]
anchor=' b schedule\nschedule:\n'
assert clean.count(anchor)==1
guest={
 'owner-a':clean,
 'owner-b':clean.replace('0x02003100','0x03001100').replace('0x02003200','0x03001200').replace('.org 0x200','.org 0x240'),
 'bad-field':clean.replace(' str r1,[r0]\n b separator',' str r1,[r0,#8]\n b separator'),
 'bad-branch':clean.replace(anchor,' bx r3\nschedule:\n'),
 'bad-mode':clean.replace('ldr r1,=worker+1','ldr r1,=worker'),
 'wrong-owner':clean.replace(anchor,' ldr r4,=0x02003140\n'+anchor),
}
for n,s in guest.items(): (Path(sys.argv[2])/(n+'.s')).write_text(s)
PY
for n in owner-a owner-b bad-field bad-branch bad-mode wrong-owner; do
 "${arm}as" "$d/$n.s" -o "$d/$n.o"
 "${arm}ld" -Ttext 0x08000000 "$d/$n.o" -o "$d/$n.elf"
 "${arm}objcopy" -O binary "$d/$n.elf" "$d/$n.gba"
 "${arm}nm" "$d/$n.elf" >"$d/$n.symbols"
 args=("$d/$n.gba" 4 --profile "$root/tools/profile-empty.json" --no-cartridge)
 node "$root/tools/recompiler.js" "${args[@]}" --java-dir "$d/$n-plain" --audit "$d/$n-plain.json"
 node "$d/tools/recompiler.js" "${args[@]}" --java-dir "$d/$n-default" --audit "$d/$n-default.json"
 diff -qr "$d/$n-plain" "$d/$n-default"
 cmp "$d/$n-plain.json" "$d/$n-default.json"
 node "$d/tools/recompiler.js" "${args[@]}" --experimental-retained-preview \
   --java-dir "$d/$n-quarantined" --audit "$d/$n-preview.json"
 # This Java is only a compiler receipt. Never retain a runnable preview dispatch.
 rm -- "$d/$n-quarantined/"*.java
 rmdir -- "$d/$n-quarantined"
done
node - "$d" <<'JS'
const a=require('node:assert/strict'),fs=require('node:fs');
const d=process.argv[2];
const read=n=>require(d+'/'+n+'-preview.json').retainedTranslationPreview;
for(const n of ['owner-a','owner-b']){
 const worker=fs.readFileSync(d+'/'+n+'.symbols','utf8').match(/^([0-9a-f]+) T worker$/m);
 a.ok(worker);
 const entry=parseInt(worker[1],16)|1;
 const r=read(n);
 a.deepEqual(r.roots,[entry]);a.deepEqual(r.entryKeys,[entry]);
 a.match(r.authority,/^none;/);
 a.deepEqual(r.references,[{target:entry,roles:{publication:"word-store",ownerReference:"word-load",
     slotReference:"word-load",use:"thumb-bx"}}]);
 const plain=require(d+'/'+n+'-plain.json');
 a.equal(plain.budget,4);
 a.equal(plain.retainedTranslationPreview,undefined);
 const output=fs.readdirSync(d+'/'+n+'-plain').filter(f=>/^JavaBlock[0-9]+\.java$/.test(f));
 const dispatch=output.some(f=>fs.readFileSync(d+'/'+n+'-plain/'+f,'utf8').split('\n')
                .some(line=>line.startsWith('case 0x'+entry.toString(16)+':')));
 a.equal(dispatch,false,'ordinary cap did not spend independently on preview root');
 const baselineKeys=new Set(output.flatMap(f=>[...fs.readFileSync(d+'/'+n+'-plain/'+f,'utf8')
       .matchAll(/^case 0x([0-9a-f]+):/gm)].map(m=>parseInt(m[1],16))));
 const previewKeys=new Set(r.emittedKeys);
 a.equal(previewKeys.size,4);
 a.equal(baselineKeys.size,4);
 a.deepEqual([...previewKeys].filter(x=>!baselineKeys.has(x)),[entry]);
 a.equal([...baselineKeys].filter(x=>!previewKeys.has(x)).length,1);
 a.equal(require(d+'/'+n+'-preview.json').budget,plain.budget);
}
for(const n of ['bad-field','bad-branch','bad-mode','wrong-owner']){
 const r=read(n);a.deepEqual(r.roots,[]);a.deepEqual(r.references,[]);a.deepEqual(r.entryKeys,[]);
}
a.notDeepEqual(read('owner-a').roots,read('owner-b').roots);
console.log('PASS two referenced preview roots at equal cap (one displaced block each), four false roots refused, defaults identical');
JS
