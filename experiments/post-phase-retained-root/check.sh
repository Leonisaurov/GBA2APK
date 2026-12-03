#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "$0")" && pwd)
root=$(realpath "${GBA2APK_ROOT:-$self/../..}")
d=$(mktemp -d "${TMPDIR:-/tmp}/post-phase-retained.XXXXXX"); trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
p="$root/experiments/retained-root-preview"
mkdir "$d/tools"
for f in "$root/tools/"*; do
 [[ ${f##*/} == recompiler.js || ${f##*/} == generated ]] || ln -s "$f" "$d/tools/"
done
cp "$p/plan.js" "$d/tools/retained-preview-plan.js"
cp "$p/indexed-plan.js" "$d/tools/retained-indexed-plan.js"
ln -s "$root/experiments/retained-scheduler-inspector/inspect.js" "$d/tools/retained-inspector.js"
node "$self/overlay.js" "$root/tools/recompiler.js" "$d/tools/recompiler.js"
# Two explicit raw leaves before all linked consumer/publisher literals.
sed '/\.byte 0x96/a\ .org 0xc0\n .arm\n .global raw0, raw1\n raw0:b raw0\n raw1:b raw1\n .word raw0,raw1' "$p/indexed.s" >"$d/case.s"
for id in 0 1; do
 "${arm}as" --defsym "neighbor=$id" "$d/case.s" -o "$d/$id.o"
 "${arm}ld" -Ttext 0x08000000 "$d/$id.o" -o "$d/$id.elf"
 "${arm}objcopy" -O binary "$d/$id.elf" "$d/$id.gba"
 "${arm}nm" "$d/$id.elf" >"$d/$id.sym"
done
run(){
 local name=$1 script=$2 id=$3 cap=$4; shift 4
 node "$script" "$d/$id.gba" "$cap" --no-cartridge --profile "$root/tools/profile-empty.json" \
    --java-dir "$d/$name" --audit "$d/$name.json" --audit-pointer-targets "0x080000c0,0x080000c4" "$@" 2>"$d/$name.log"
}
ov="$d/tools/recompiler.js"; normal="$root/tools/recompiler.js"
run measure "$ov" 0 32 --experiment-observe-post-phase
phase=$(node -p 'require(process.argv[1]).postPhaseExperiment.phaseA.length' "$d/measure.json")
(( phase > 0 ))
cap=$(( phase+2 ))
run normal "$normal" 0 "$cap"
run off "$ov" 0 "$cap"
diff -qr "$d/normal" "$d/off"; cmp "$d/normal.json" "$d/off.json"
run plain "$ov" 0 "$cap" --experiment-observe-post-phase
run reserved "$ov" 0 "$cap" --experiment-reserve-post-phase
run fullbase "$ov" 0 "$phase" --experiment-observe-post-phase
run full "$ov" 0 "$phase" --experiment-reserve-post-phase
run negativebase "$ov" 1 "$cap" --experiment-observe-post-phase
run negative "$ov" 1 "$cap" --experiment-reserve-post-phase
diff -qr "$d/normal" "$d/plain"
diff -qr "$d/fullbase" "$d/full"
diff -qr "$d/negativebase" "$d/negative"
node - "$d" <<'NODE'
const a=require("node:assert/strict"),fs=require("node:fs"),d=process.argv[2];
const read=n=>require(d+"/"+n+".json");
const symbol=n=>parseInt(fs.readFileSync(d+"/0.sym","utf8").match(new RegExp("^([0-9a-f]+) T "+n+"$","m"))[1],16);
const raw0=symbol("raw0"),raw1=symbol("raw1"),target=symbol("worker")|1;
const b=read("plain"),p=read("reserved"),x=b.postPhaseExperiment,y=p.postPhaseExperiment;
a.deepEqual(x.phaseA,y.phaseA);a.ok(x.phaseA.length>0);
a.deepEqual(x.finalKeys.slice(x.phaseA.length),[raw0,raw1]);
a.deepEqual(y.finalKeys.slice(y.phaseA.length),[target,raw0]);
a.deepEqual([...x.finalKeys].filter(k=>!y.finalKeys.includes(k)),[raw1]);
a.deepEqual([...y.finalKeys].filter(k=>!x.finalKeys.includes(k)),[target]);
a.equal(y.decision.attempt,target);a.equal(y.decision.outcome,"reserved");
a.deepEqual(y.decision.emitted,[target]);
const raw=r=>r.pointerSchedule.targets.find(k=>k.key===raw1);
a.equal(raw(b).rawAttempts,1);a.equal(raw(p).rawAttempts,0);
a.equal(b.translatedBlocks,p.translatedBlocks);a.equal(p.budgetReached,true);
for(const [base,on,want] of [["fullbase","full","phase-a-full"],["negativebase","negative","no-candidate"]]){
 const first=read(base).postPhaseExperiment,next=read(on).postPhaseExperiment;
 a.deepEqual(first.phaseA,next.phaseA);a.deepEqual(first.finalKeys,next.finalKeys);
 a.equal(next.decision.outcome,want);a.equal(next.decision.attempt,null);
 a.deepEqual(next.decision.emitted,[]);
}
console.log(JSON.stringify({phaseA:x.phaseA.map(b=>b.key),budget:p.budget,
    gained:target,displacedRaw:raw1,phaseAFull:"no reservation",noCandidate:"no reservation",
    runtimeRun:false}));
NODE
