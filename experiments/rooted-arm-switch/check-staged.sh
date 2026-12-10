#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
p=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
: "${ARM_GCC:?Set ARM_GCC to an ARM GCC compiler (tested with GCC 14.2.1)}"
java=${JAVA:-java}
if [[ -n "${JAVAC:-}" ]]; then compiler=("$JAVAC" -J-Xmx384m)
elif command -v javac >/dev/null; then compiler=(javac -J-Xmx384m)
else compiler=("$java" -Xmx384m -m jdk.compiler/com.sun.tools.javac.Main)
fi
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
"${p}as" "$here/staged-boot.s" -o "$work/boot.o"
for mode in positive side; do
    dir="$work/$mode"
    mkdir "$dir"
    flags=()
    if [[ "$mode" == side ]]; then flags=(-DSIDE_ENTRY=1);fi
    "$ARM_GCC" -mcpu=arm7tdmi -marm -mno-thumb-interwork -Os -ffreestanding -fno-builtin \
        -fno-unwind-tables -fno-asynchronous-unwind-tables "${flags[@]}" -S "$here/staged-switch.c" -o "$dir/switch.s"
    "${p}as" "$dir/switch.s" -o "$dir/switch.o"
    "${p}ld" -T "$here/../compiler-matrix/layout.ld" "$work/boot.o" "$dir/switch.o" -o "$dir/guest.elf"
    "${p}objcopy" -O binary "$dir/guest.elf" "$dir/guest.gba"
    "${p}nm" -P --defined-only "$dir/guest.elf" > "$dir/nm"
    opts=(--profile "$root/tools/profile-empty.json" --no-cartridge --arm-rooted-switch)
    node "$root/tools/recompiler.js" "$dir/guest.gba" 400 "${opts[@]}" \
        --java-dir "$dir/baseline" --audit "$dir/base-audit.json"
    node "$root/tools/recompiler.js" "$dir/guest.gba" 400 "${opts[@]}" --arm-rooted-switch-staged-cases \
        --java-dir "$dir/java" --audit "$dir/audit.json"
    node - "$dir" "$mode" <<'JS'
const a=require("node:assert/strict"),fs=require("node:fs"),[p,mode]=process.argv.slice(2);
const baseline=require(p+"/base-audit.json"),result=require(p+"/audit.json");
const audit=result.armRootedSwitches;
const symbol=/^jump T ([\da-f]+)/m.exec(fs.readFileSync(p+"/nm","utf8"));
a.ok(symbol);
const load=parseInt(symbol[1],16)+12;
const trial=audit.tentativeCases[0];
a.equal(trial?.site,load,JSON.stringify(audit));
a.ok(trial.missing>0);
a.equal(baseline.armRootedSwitches.admitted.length,0);
a.equal(baseline.armRootedSwitches.blocked[0]?.reason,"tentative-case-not-emitted");
if(mode==="positive"){
    const plan=audit.admitted[0];
    a.equal(plan?.caseAuthority,"staged-bounded-relative",JSON.stringify(audit));
    a.equal(plan?.kind,"relative-byte");
    a.equal(plan.stagedEntries,trial.missing);
    a.equal(result.translatedBlocks,baseline.translatedBlocks+plan.stagedEntries);
}else{
    a.equal(audit.admitted.length,0,JSON.stringify(audit));
    a.equal(trial.reason,"case-interior-edge");
    a.equal(result.translatedBlocks,baseline.translatedBlocks);
    a.ok(!fs.existsSync(p+"/java/NativeLocalArmDispatch.java"));
}
console.log(mode+" ARM GCC: "+JSON.stringify(audit));
JS
    if [[ "$mode" == positive ]]; then
        node "$root/tools/recompiler.js" "$dir/guest.gba" 14 "${opts[@]}" --arm-rooted-switch-staged-cases \
            --java-dir "$dir/limited" --audit "$dir/limited.json"
        node -e 'const a=require("node:assert/strict"),x=require(process.argv[1]);
            a.equal(x.armRootedSwitches.blocked[0].reason,"staged-case-budget");a.equal(x.translatedBlocks,7);' "$dir/limited.json"
        test ! -e "$dir/limited/NativeLocalArmDispatch.java"
        if node "$here/tamper-staged.js" "$root/tools/recompiler.js" "$dir/guest.gba" 400 "${opts[@]}" \
            --arm-rooted-switch-staged-cases --java-dir "$dir/tampered" >"$dir/tampered.log" 2>&1; then
            echo "accepted deliberately corrupted staged output" >&2; exit 1
        fi
        grep -Fq 'staged ARM case revalidation: unexpected instruction' "$dir/tampered.log"
        test ! -e "$dir/tampered/Program.java"
    fi
    rm "$dir/guest.gba" "$dir/guest.elf"
    "${compiler[@]}" -source 8 -target 8 -d "$dir/classes" "$dir/java/"*.java \
        "$root/java/src/com/gba2apk/game/"*.java "$here/StagedCaseProbe.java"
    outcome=accept
    [[ "$mode" != side ]] || outcome=reject
    "$java" -Xmx128m -XX:ActiveProcessorCount=2 -cp "$dir/classes" com.gba2apk.game.StagedCaseProbe "$outcome"
done
echo "PASS exact staged relative targets with real ARM GCC C and real interior veto"
