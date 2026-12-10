#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
p=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
: "${ARM_CLANG:?Clang 19.1.7}"
: "${ARM_GCC:?ARM GCC 14.2.1}"
: "${MGBA_LIBRETRO:?mGBA libretro core}"
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
common=(-mcpu=arm7tdmi -marm -ffreestanding -fno-unwind-tables -fno-asynchronous-unwind-tables)
"$ARM_CLANG" --target=arm-none-eabi "${common[@]}" -Oz -fPIC -c "$here/../rooted-arm-switch/clang-tail.c" -o "$work/rich.o"
for tool in clang gcc; do
    for v in DIRECT CALLBACK DYNAMIC DYNAMIC_DECOY; do
        dir="$work/$tool-$v";mkdir "$dir"
        define=${v%%_*}
        if [[ "$tool" == clang ]];then
            "$ARM_CLANG" --target=arm-none-eabi "${common[@]}" -Os -D"$define" -c "$here/clang-entry-inventory.c" -o "$dir/entry.o"
        else
            "$ARM_GCC" "${common[@]}" -Os -D"$define" -S "$here/clang-entry-inventory.c" -o "$dir/entry.s"
            "${p}as" "$dir/entry.s" -o "$dir/entry.o"
        fi
        asm=();[[ "$define" != DYNAMIC ]]||asm=(--defsym DYNAMIC=1)
        [[ "$v" != DYNAMIC_DECOY ]]||asm+=(--defsym DECOY=1)
        "${p}as" "${asm[@]}" "$here/clang-entry-inventory-boot.s" -o "$dir/boot.o"
        "${p}ld" --defsym 'tail_entry=jump+0x88' -T "$here/../compiler-matrix/layout.ld" \
            "$dir/boot.o" "$work/rich.o" "$dir/entry.o" -o "$dir/guest.elf"
        "${p}nm" -P --defined-only "$dir/guest.elf" > "$dir/nm"
        "${p}objdump" -r "$dir/entry.o" > "$dir/reloc"
        "${p}objcopy" -O binary "$dir/guest.elf" "$dir/guest.gba"
        node "$here/inventory-clang-entries.js" "$dir/guest.gba" "$dir/nm" "$dir/reloc" > "$dir/inventory.json"
        node - "$dir/inventory.json" "$tool" "$v" <<'JS'
const assert=require("node:assert/strict"),[file,tool,variant]=process.argv.slice(2),x=require(file);
assert.equal(x.evidence.kind,{DIRECT:"direct-incoming",CALLBACK:"materialized-callback-candidate",
    DYNAMIC:"unresolved-register-incoming",DYNAMIC_DECOY:"unresolved-register-incoming"}[variant]);
assert.equal(x.safeToAssumeNoAdditionalEntries,false);
assert.equal(x.rawHits.length,Number(variant==="CALLBACK"||variant==="DYNAMIC_DECOY"));
console.log(tool+"/"+variant+" "+JSON.stringify(x.evidence)+"; aligned raw hits="+x.rawHits.length);
JS
        python3 "$here/../rooted-arm-switch/clang-tail-oracle.py" "$MGBA_LIBRETRO" "$dir/guest.gba" signed-stage
        node "$root/tools/recompiler.js" "$dir/guest.gba" 400 --profile "$root/tools/profile-empty.json" \
            --no-cartridge --arm-rooted-switch --arm-rooted-switch-staged-cases --arm-rooted-switch-staged-signed-words \
            --java-dir "$dir/java" --audit "$dir/audit.json"
        node - "$dir/audit.json" "$v" <<'JS'
const a=require("node:assert/strict"),[f,variant]=process.argv.slice(2),x=require(f);
a.equal(x.armRootedSwitches.defaultReady,false);
a.equal(x.findings.unresolvedIndirect,Number(variant!=="DIRECT"));
console.log("general unresolved="+x.findings.unresolvedIndirect+
    ", rooted scope unresolved="+JSON.stringify(x.armRootedSwitches.unresolved));
JS
    done
done
