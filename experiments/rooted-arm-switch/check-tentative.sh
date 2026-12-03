#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
p=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
java=${JAVA:-java}
if [[ -n "${JAVAC:-}" ]]; then compiler=("$JAVAC" -J-Xmx384m)
elif command -v javac >/dev/null; then compiler=(javac -J-Xmx384m)
else compiler=("$java" -Xmx384m -m jdk.compiler/com.sun.tools.javac.Main)
fi
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
for mode in 5 6 7 8 9 10; do
    dir="$work/$mode"
    mkdir "$dir"
    "${p}as" --defsym MODE="$mode" "$here/opt-in.s" -o "$dir/guest.o"
    "${p}ld" -T "$here/../compiler-matrix/layout.ld" "$dir/guest.o" -o "$dir/guest.elf"
    "${p}objcopy" -O binary "$dir/guest.elf" "$dir/guest.gba"
    node "$root/tools/recompiler.js" "$dir/guest.gba" 400 --profile "$root/tools/profile-empty.json" \
        --no-cartridge --arm-rooted-switch --java-dir "$dir/java" --audit "$dir/audit.json"
    node - "$dir/audit.json" "$mode" <<'JS'
const a=require("node:assert/strict"),{armRootedSwitches:r}=require(process.argv[2]),mode=+process.argv[3];
a.equal(r.defaultReady,false);
if(mode===10){
    a.equal(r.admitted.length,0,JSON.stringify(r));
    a.equal(r.tentativeCases.length,2,JSON.stringify(r));
    a.ok(r.tentativeCases.some(x=>x.closed&&x.decoded===4));
    a.ok(r.tentativeCases.some(x=>!x.closed&&x.unknown.length===1));
    a.equal(r.tentativeFixedPointComplete,false);
    a.ok(r.blocked.some(x=>x.reason==="incomplete-tentative-fixed-point"));
    console.log("tentative mode 10: incomplete sibling withheld otherwise closed case");
    process.exit(0);
}
const proof=r.tentativeCases[0];
a.equal(r.tentativeCases.length,1);
a.equal(r.tentativeFixedPointComplete,mode===5);
if(mode===5){
    a.equal(r.admitted.length,1,JSON.stringify(r));
    a.equal(r.admitted[0].caseAuthority,"bounded-table-conditional");
    a.ok(r.unresolved.includes(r.admitted[0].site));
    a.equal(proof.closed,true);
    a.equal(proof.decoded,4);
    a.equal(proof.branches,2);
}else{
    a.equal(r.admitted.length,0);
    a.equal(proof.closed,false);
    const reason={6:"case-interior-edge",7:"case-not-emitted",8:"unsupported-case-transfer-or-instruction",9:"case-budget"}[mode];
    a.equal(proof.reason,reason,JSON.stringify(r));
    a.equal(r.blocked[0]?.reason,"tentative-"+reason);
    if(mode===6)a.equal(proof.branches,2);
    if(mode===7)a.equal(proof.decoded,0);
    if(mode===8)a.equal(proof.unknown.length,1);
    if(mode===9)a.equal(proof.decoded,48);
}
console.log("tentative mode "+mode+": "+JSON.stringify(proof));
JS
    if [[ "$mode" == 5 ]]; then
        grep -Fq "readProvedCartWord(" "$dir/java/JavaBlock0.java"
        node "$root/tools/recompiler.js" "$dir/guest.gba" 400 --profile "$root/tools/profile-empty.json" \
            --no-cartridge --arm-rooted-switch --java-dir "$dir/no-audit"
        diff -qr "$dir/java" "$dir/no-audit"
    else
        test ! -e "$dir/java/NativeLocalArmDispatch.java"
    fi
    rm "$dir/guest.gba" "$dir/guest.o" "$dir/guest.elf"
    if [[ "$mode" == 5 || "$mode" == 6 ]]; then
        "${compiler[@]}" -source 8 -target 8 -d "$dir/classes" "$dir/java/"*.java \
            "$root/java/src/com/gba2apk/game/"*.java "$here/RootedOptInProbe.java"
        outcome=accept
        [[ "$mode" != 6 ]] || outcome=reject
        "$java" -Xmx128m -XX:ActiveProcessorCount=2 -cp "$dir/classes" com.gba2apk.game.RootedOptInProbe "$outcome"
    fi
done
echo "PASS tentative ARM case closure, secondary interior veto, not-emitted and unknown fail-closed"
