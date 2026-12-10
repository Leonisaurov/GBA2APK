#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../.." && pwd)
p=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
: "${ARM_CLANG:?Provide Clang 19.1.7}"
: "${MGBA_LIBRETRO:?Provide an mGBA libretro core}"
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
cc=("$ARM_CLANG" --target=arm-none-eabi -mcpu=arm7tdmi -marm -Oz -ffreestanding -fPIC)
"${cc[@]}" -c "$here/clang-tail.c" -o "$work/switch.o"
for spec in 'yes:-:pass' 'third:0x02000240:pass' 'end:0x0203fffc:mirrored-EWRAM-read' 'rom:0x08000000:non-EWRAM-base' 'unaligned:0x02000002:unaligned-base' \
            'mirror:0x02040000:mirrored-EWRAM-base' 'overlap:0x02000004:overlapping-physical-caller-footprint'; do
    IFS=: read -r name value expected <<< "$spec"
    dir="$work/$name"; mkdir "$dir"; defs=(); asm=()
    if [[ "$value" != "-" ]];then defs=(-DTHIRD="$value"); asm=(--defsym THIRD=1);fi
    "${cc[@]}" "${defs[@]}" -c "$here/clang-fixed-callers.c" -o "$dir/callers.o"
    "${p}as" "${asm[@]}" "$here/clang-fixed-callers-boot.s" -o "$dir/boot.o"
    "${p}ld" -T "$here/../compiler-matrix/layout.ld" "$dir/boot.o" "$dir/callers.o" "$work/switch.o" -o "$dir/guest.elf"
    "${p}nm" -P --defined-only "$dir/guest.elf" > "$dir/guest.nm"
    "${p}objcopy" -O binary "$dir/guest.elf" "$dir/guest.gba"
    if [[ "$expected" == pass ]];then
        node "$here/prove-clang-fixed-callers.js" "$dir/guest.gba" "$dir/guest.nm" > "$dir/proof.json"
        node - "$dir/proof.json" "$name" <<'JS'
const a=require("node:assert/strict"),p=require(process.argv[2]);
a.equal(p.defaultReady,false);
const bases=[0x02000000,0x02000100];
if(process.argv[3]==="third")bases.push(0x02000240);
a.deepEqual(p.callers.map(x=>x.base),bases);
a.equal(p.receipt.length,9*bases.length);
const reads=p.receipt.filter(x=>"read" in x);
a.equal(reads.length,8*bases.length);
a.deepEqual(reads.map(x=>x.read),Array.from({length:8},(_,x)=>bases.map(base=>base+4*x)).flat());
a.ok(reads.every(x=>x.read===x.write));
console.log("PASS "+reads.length+" in-range reads/stores plus "+bases.length+" default writes");
JS
        python3 "$here/clang-fixed-callers-oracle.py" "$MGBA_LIBRETRO" "$dir/guest.gba"
        node "$root/tools/recompiler.js" "$dir/guest.gba" 400 --profile "$root/tools/profile-empty.json" \
          --no-cartridge --arm-rooted-switch --arm-rooted-switch-staged-cases --arm-rooted-switch-staged-signed-words \
          --java-dir "$dir/java" --audit "$dir/audit.json"
        if [[ "$name" == yes ]] && grep -R -Fq '/* 0x800018c:' "$dir/java"; then
            echo "expected actual first shared LDR to be absent from normal output" >&2; exit 1
        fi
        node -e 'const a=require("node:assert/strict"),x=require(process.argv[1]).armRootedSwitches;a.equal(x.admitted.length,0)' "$dir/audit.json"
    else
        if node "$here/prove-clang-fixed-callers.js" "$dir/guest.gba" "$dir/guest.nm" 2>"$dir/deny"; then
            echo "accepted caller $name" >&2; exit 1
        fi
        grep -Fx "$expected" "$dir/deny"
    fi
done
