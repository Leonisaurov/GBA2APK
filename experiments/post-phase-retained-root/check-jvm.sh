#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "$0")" && pwd)
root=$(realpath "${GBA2APK_ROOT:-$self/../..}")
d=$(mktemp -d "${TMPDIR:-/tmp}/post-phase-jvm.XXXXXX"); trap 'rm -rf "$d"' EXIT
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
p="$root/experiments/retained-root-preview"
mkdir "$d/tools"
for f in "$root/tools/"*; do
 [[ ${f##*/} == recompiler.js || ${f##*/} == generated ]] || ln -s "$f" "$d/tools/"
done
cp "$p/plan.js" "$d/tools/retained-preview-plan.js"
cp "$p/indexed-plan.js" "$d/tools/retained-indexed-plan.js"
ln -s "$root/experiments/retained-scheduler-inspector/inspect.js" "$d/tools/retained-inspector.js"
node "$root/experiments/post-phase-retained-root/overlay.js" "$root/tools/recompiler.js" "$d/tools/recompiler.js"
sed '/\.byte 0x96/a\ .org 0xc0\n .arm\n .global raw0, raw1\n raw0:b raw0\n raw1:b raw1\n .word resume+1,raw0,raw1' "$p/indexed.s" >"$d/case.s"
for id in 0 1; do
 "${arm}as" --defsym "neighbor=$id" "$d/case.s" -o "$d/$id.o"
 "${arm}ld" -Ttext 0x08000000 "$d/$id.o" -o "$d/$id.elf"
 "${arm}objcopy" -O binary "$d/$id.elf" "$d/$id.gba"
 "${arm}nm" "$d/$id.elf" >"$d/$id.sym"
done
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null;then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8)
fi
for mode in baseline reserved negative; do
 id=0; opt=--experiment-reserve-post-phase
 [[ $mode != baseline ]] || opt=--experiment-observe-post-phase
 [[ $mode != negative ]] || id=1
 node "$d/tools/recompiler.js" "$d/$id.gba" 7 --profile "$root/tools/profile-empty.json" --no-cartridge \
  --java-dir "$d/$mode" --audit "$d/$mode.json" "$opt"
 "${compiler[@]}" -d "$d/classes-$mode" "$d/$mode/"*.java "$root/java/src/com/gba2apk/game/"*.java "$self/Probe.java"
 worker=$(awk '$3=="worker"{print $1}' "$d/$id.sym"); marker=$(awk '$3=="resume"{print $1}' "$d/$id.sym")
 node - "$d/$mode.json" "$worker" "$marker" "$mode" <<'AUDIT'
const a=require("node:assert/strict");
const [file,worker,marker,mode]=process.argv.slice(2);
const r=require(file),p=r.postPhaseExperiment,w=parseInt(worker,16)|1,m=parseInt(marker,16)|1;
a.equal(r.translatedBlocks,7);
a.ok(p.finalKeys.includes(m),"marker must already be compiled");
a.equal(p.phaseA.some(b=>b.key===w),false,"worker must not enter through phase A");
a.equal(p.finalKeys.includes(w),mode==="reserved");
if(mode==="reserved")a.deepEqual(p.decision.emitted,[w]);
if(mode==="negative"){a.equal(p.decision.outcome,"no-candidate");a.equal(p.decision.attempt,null);}
AUDIT
 "${j}java" -cp "$d/classes-$mode" com.gba2apk.game.Probe "$worker" "$marker" "$mode"
done
