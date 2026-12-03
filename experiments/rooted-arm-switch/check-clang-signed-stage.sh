#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
p=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
: "${ARM_CLANG:?Provide exact-layout Clang 19 (tested 19.1.7)}"
: "${MGBA_LIBRETRO:?Provide mGBA libretro core}"
java=${JAVA:-java}
if command -v "${JAVAC:-javac}" >/dev/null;then cc=("${JAVAC:-javac}" -J-Xmx384m)
else cc=("$java" -Xmx384m -m jdk.compiler/com.sun.tools.javac.Main)
fi
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
"${p}as" "$here/clang-signed-stage-boot.s" -o "$work/boot.o"
"${p}as" "$here/staged-boot.s" -o "$work/unrooted.o"
for mode in accept side unrooted; do
    dir="$work/$mode"; mkdir "$dir"
    boot="$work/boot.o"; flags=()
    [[ "$mode" != unrooted ]] || boot="$work/unrooted.o"
    [[ "$mode" != side ]] || flags=(-DSIDE_ENTRY)
    "$ARM_CLANG" --target=arm-none-eabi -mcpu=arm7tdmi -marm -Oz -ffreestanding -fPIC "${flags[@]}" \
        -c "$here/clang-signed-stage.c" -o "$dir/tail.o"
    "${p}ld" -T "$here/../compiler-matrix/layout.ld" "$boot" "$dir/tail.o" -o "$dir/guest.elf"
    "${p}objcopy" -O binary "$dir/guest.elf" "$dir/guest.gba"
    python3 "$here/clang-tail-oracle.py" "$MGBA_LIBRETRO" "$dir/guest.gba" signed-stage
    args=(--profile "$root/tools/profile-empty.json" --no-cartridge --arm-rooted-switch --arm-rooted-switch-staged-cases)
    node "$root/tools/recompiler.js" "$dir/guest.gba" 400 "${args[@]}" --java-dir "$dir/baseline" --audit "$dir/base.json"
    node "$root/tools/recompiler.js" "$dir/guest.gba" 400 "${args[@]}" --arm-rooted-switch-staged-signed-words \
        --java-dir "$dir/java" --audit "$dir/audit.json"
    node - "$dir" "$mode" <<'JS'
const a=require("node:assert/strict"),[p,mode]=process.argv.slice(2),before=require(p+"/base.json"),res=require(p+"/audit.json");
const r=res.armRootedSwitches;
a.equal(before.armRootedSwitches.admitted.length,0);
a.equal(r.defaultReady,false);
if(mode==="accept"){
    a.equal(r.admitted[0]?.caseAuthority,"staged-bounded-signed-relative-word");
    a.equal(r.admitted[0]?.stagedEntries,8);
    a.equal(res.translatedBlocks,before.translatedBlocks+8);
}else{
    a.equal(r.admitted.length,0);
    a.equal(r.blocked[0]?.reason,mode==="side"?"alternate-interior-edge":"tentative-case-successor-not-emitted");
    a.equal(res.translatedBlocks,before.translatedBlocks);
}
console.log(mode+" "+JSON.stringify(r));
JS
    if [[ "$mode" == accept ]]; then
        rm "$dir/guest.gba" "$dir/guest.elf"
        "${cc[@]}" -source 8 -target 8 -d "$dir/classes" "$dir/java/"*.java "$root/java/src/com/gba2apk/game/"*.java "$here/SignedWordProbe.java"
        "$java" -Xmx128m -XX:ActiveProcessorCount=2 -cp "$dir/classes" com.gba2apk.game.SignedWordProbe
    else
        test ! -e "$dir/java/NativeLocalArmDispatch.java"
    fi
done
