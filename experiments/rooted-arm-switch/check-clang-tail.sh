#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
p=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
: "${ARM_CLANG:?Provide Clang 19 (tested with 19.1.7)}"
: "${MGBA_LIBRETRO:?Provide an mGBA libretro core}"
java=${JAVA:-java}
if command -v "${JAVAC:-javac}" >/dev/null; then compiler=("${JAVAC:-javac}" -J-Xmx384m)
else compiler=("$java" -Xmx384m -m jdk.compiler/com.sun.tools.javac.Main)
fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
"${p}as" "$here/clang-tail-boot.s" -o "$work/boot.o"
for mode in pic abs; do
    dir="$work/$mode"
    mkdir "$dir"
    flags=()
    [[ "$mode" != pic ]] || flags=(-fPIC)
    "$ARM_CLANG" --target=arm-none-eabi -mcpu=arm7tdmi -marm -Oz -ffreestanding "${flags[@]}" \
        -c "$here/clang-tail.c" -o "$dir/tail.o"
    "${p}ld" -T "$here/../compiler-matrix/layout.ld" "$work/boot.o" "$dir/tail.o" -o "$dir/guest.elf"
    "${p}objdump" -d "$dir/guest.elf" > "$dir/dis"
    grep -Eq 'e5910000.*ldr' "$dir/dis"
    grep -Eq '1222200c.*eorne' "$dir/dis"
    if [[ "$mode" == pic ]]; then
        grep -Eq 'e7930100.*ldr' "$dir/dis"
        grep -Eq 'e083f000.*add' "$dir/dis"
    else
        grep -Eq 'e793f100.*ldr' "$dir/dis"
    fi
    "${p}objcopy" -O binary "$dir/guest.elf" "$dir/guest.gba"
    python3 "$here/clang-tail-oracle.py" "$MGBA_LIBRETRO" "$dir/guest.gba"
    node "$root/tools/recompiler.js" "$dir/guest.gba" 400 --profile "$root/tools/profile-empty.json" \
        --no-cartridge --arm-rooted-switch --arm-rooted-switch-staged-cases --java-dir "$dir/java" --audit "$dir/audit.json"
    node - "$dir/audit.json" "$mode" <<'JS'
const a=require("node:assert/strict"), [f,mode]=process.argv.slice(2), v=require(f), r=v.armRootedSwitches;
a.equal(r.defaultReady,false);
a.equal(r.admitted.length,0);
if(mode==="pic"){
    a.equal(r.blocked.length,0); // explicit detector coverage gap, not success
    a.equal(r.unresolved.length,0);
    if(process.env.EXPECT_SIGNED_DIAGNOSTIC==="1"){
        const x=r.unsupportedFormats?.[0]; a.equal(x?.kind,"signed-relative-word");
        a.equal(x.entries,8); a.equal(x.transfer,x.site+4); a.equal(x.table,x.site+8);
    }
}else{
    a.equal(r.blocked[0]?.reason,"tentative-unsupported-case-transfer-or-instruction");
    a.equal(r.tentativeCases[0]?.decoded,1);
    a.equal(r.tentativeCases[0]?.missing,0);
}
console.log(mode+" ARM Clang: "+JSON.stringify(r));
JS
    if [[ "$mode" == pic && "${EXPECT_SIGNED_DIAGNOSTIC:-0}" == 1 ]]; then
        node - "$dir" <<'JS'
const fs=require("node:fs"),p=process.argv[2], x=require(p+"/audit.json").armRootedSwitches.unsupportedFormats[0];
const raw=fs.readFileSync(p+"/guest.gba");
for(const [variant,value] of [["signed",0x080000c0-x.table],["inside",0],["unaligned",1],["overflow",0x7ffffffc]]){
    // Case zero is not selected by the three guest probes.
    const rom=Buffer.from(raw); rom.writeInt32LE(value,x.table-0x08000000);
    fs.writeFileSync(p+"/"+variant+".gba",rom);
}
JS
        python3 "$here/clang-tail-oracle.py" "$MGBA_LIBRETRO" "$dir/signed.gba"
        for variant in signed inside unaligned overflow; do
            node "$root/tools/recompiler.js" "$dir/$variant.gba" 400 --profile "$root/tools/profile-empty.json" \
                --no-cartridge --arm-rooted-switch --arm-rooted-switch-staged-cases \
                --java-dir "$dir/$variant-java" --audit "$dir/$variant.json"
            node -e 'const a=require("node:assert/strict"),x=require(process.argv[1]).armRootedSwitches;
                a.equal(x.unsupportedFormats?.length??0,Number(process.argv[2]==="signed"));
                a.equal(x.admitted.length,0);' "$dir/$variant.json" "$variant"
        done
    fi
    rm "$dir/guest.gba" "$dir/guest.elf"
    "${compiler[@]}" -source 8 -target 8 -d "$dir/classes" "$dir/java/"*.java \
        "$root/java/src/com/gba2apk/game/"*.java "$here/ClangTailDenialProbe.java"
    "$java" -Xmx128m -XX:ActiveProcessorCount=2 -cp "$dir/classes" com.gba2apk.game.ClangTailDenialProbe
done
