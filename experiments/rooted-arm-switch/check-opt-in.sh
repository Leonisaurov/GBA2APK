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
trap 'rm -rf -- "$work"' EXIT
for mode in 0 1 2 3 4; do
    dir="$work/$mode"
    mkdir "$dir"
    "${p}as" --defsym MODE="$mode" "$here/opt-in.s" -o "$dir/guest.o"
    "${p}ld" -T "$here/../compiler-matrix/layout.ld" "$dir/guest.o" -o "$dir/guest.elf"
    "${p}objcopy" -O binary "$dir/guest.elf" "$dir/guest.gba"
    budget=400
    [[ "$mode" != 3 ]] || budget=3
    node "$root/tools/recompiler.js" "$dir/guest.gba" "$budget" --profile "$root/tools/profile-empty.json" \
        --no-cartridge --arm-rooted-switch --java-dir "$dir/java" --audit "$dir/audit.json"
    node - "$dir/audit.json" "$mode" <<'JS'
const assert=require("node:assert/strict"),{armRootedSwitches:a}=require(process.argv[2]),mode=+process.argv[3];
assert.equal(a.defaultReady,false);
if(mode===0||mode===2||mode===4){
    assert.equal(a.admitted.length,1,JSON.stringify(a));
    assert.ok(a.unresolved.includes(a.admitted[0].site+(mode===4?4:0))); // does not close unknown entrances
    assert.equal(a.unresolved.length,mode===2?2:1,JSON.stringify(a));
}else{
    assert.equal(a.admitted.length,0,JSON.stringify(a));
    if(mode===1)assert.equal(a.blocked[0]?.reason,"alternate-interior-edge",JSON.stringify(a));
    if(mode===3)assert.equal(a.status,"decoder-budget",JSON.stringify(a));
}
JS
    case "$mode" in
      0|2) grep -Fq "readProvedCartWord(" "$dir/java/JavaBlock0.java";;
      4) grep -Fq "readProvedCartByte(" "$dir/java/JavaBlock0.java";;
      1|3) test ! -e "$dir/java/NativeLocalArmDispatch.java";;
    esac
    if [[ "$mode" == 0 ]]; then
        node "$root/tools/recompiler.js" "$dir/guest.gba" 400 --profile "$root/tools/profile-empty.json" \
            --no-cartridge --arm-rooted-switch --java-dir "$dir/without-audit"
        diff -qr "$dir/java" "$dir/without-audit"
        printf '{"seeds":[134217928],"relocations":[]}\n' > "$dir/declared.json"
        node "$root/tools/recompiler.js" "$dir/guest.gba" 400 --profile "$dir/declared.json" \
            --no-cartridge --arm-rooted-switch --java-dir "$dir/declared" --audit "$dir/declared-audit.json"
        node -e 'if(require(process.argv[1]).armRootedSwitches.status!=="uncertain-profile-ownership")process.exit(1)' "$dir/declared-audit.json"
        test ! -e "$dir/declared/NativeLocalArmDispatch.java"
    fi
    rm "$dir/guest.gba" "$dir/guest.o" "$dir/guest.elf"
    if [[ "$mode" == 0 || "$mode" == 1 || "$mode" == 4 ]]; then
        "${compiler[@]}" -source 8 -target 8 -d "$dir/classes" "$dir/java/"*.java \
            "$root/java/src/com/gba2apk/game/"*.java "$here/RootedOptInProbe.java"
        outcome=accept
        [[ "$mode" != 1 ]] || outcome=reject
        "$java" -Xmx128m -XX:ActiveProcessorCount=2 -cp "$dir/classes" com.gba2apk.game.RootedOptInProbe "$outcome"
    fi
done
echo "PASS normal CLI opt-in rooted switch: detached success, interior rejection, unresolved BX, and genuine decode-budget hold"
