#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
p=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
: "${ARM_GCC:?ARM GCC 14.2.1}"
: "${ARM_CLANG:?Clang 19.1.7}"
: "${MGBA_LIBRETRO:?Native mGBA libretro core}"
w=$(mktemp -d);trap 'rm -rf "$w"' EXIT
common=(-mcpu=arm7tdmi -marm -Os -ffreestanding -fno-builtin -fno-unwind-tables -fno-asynchronous-unwind-tables)
"${p}as" "$here/boot.s" -o "$w/boot.o"
for tool in clang gcc;do
    for kind in complete partial alternate bad;do
        dir="$w/$tool-$kind";mkdir "$dir"
        flags=()
        case "$kind" in partial) flags=(-DPARTIAL);; alternate) flags=(-DALTERNATE);; bad) flags=(-DBAD_CONTROL);; esac
        if [[ "$tool" == clang ]];then
            "$ARM_CLANG" --target=arm-none-eabi "${common[@]}" "${flags[@]}" -c "$here/walker.c" -o "$dir/guest.o"
        else
            "$ARM_GCC" "${common[@]}" "${flags[@]}" -S "$here/walker.c" -o "$dir/guest.s"
            "${p}as" "$dir/guest.s" -o "$dir/guest.o"
        fi
        "${p}ld" -T "$here/layout.ld" "$w/boot.o" "$dir/guest.o" -o "$dir/guest.elf"
        "${p}objcopy" -O binary -j .text -j .crt "$dir/guest.elf" "$dir/guest.gba"
        "${p}objcopy" --dump-section .witness="$dir/meta" "$dir/guest.elf"
        "${p}nm" -P --defined-only "$dir/guest.elf" > "$dir/symbols"
        command=(node "$here/prove.js" "$dir/guest.gba" "$dir/meta" "$dir/symbols")
        if [[ "$kind" == partial || "$kind" == bad ]];then
            if "${command[@]}" > "$dir/unauthorized" 2> "$dir/deny";then
                echo "accepted unauthorized $tool/$kind" >&2;exit 1
            fi
            test ! -s "$dir/unauthorized"
            if [[ "$kind" == partial ]];then
                grep -Fxq untyped-source-lane "$dir/deny"
                cmp "$dir/guest.gba" "$w/$tool-complete/guest.gba"
                if cmp -s "$dir/meta" "$w/$tool-complete/meta";then exit 1;fi
                python3 "$here/oracle.py" "$MGBA_LIBRETRO" "$dir/guest.gba"
            else grep -Fxq source-extent-or-control "$dir/deny"
            fi
            echo "PASS $tool/$kind rejects without receipt"
        else
            "${command[@]}" > "$dir/receipt.json"
            extra=();[[ "$kind" != alternate ]]||extra=(alternate)
            python3 "$here/oracle.py" "$MGBA_LIBRETRO" "$dir/guest.gba" "${extra[@]}"
            node - "$dir/receipt.json" "$tool" "$kind" <<'JS'
const a=require("node:assert/strict"),[file,tool,kind]=process.argv.slice(2),x=require(file),alt=kind==="alternate";
a.equal(x.descriptorReads,7);
a.deepEqual(x.forms,[tool==="clang"?"LDMDA":"LDMIA"]);
a.deepEqual(x.rows.map(r=>[r.kind,r.words]),[["copy",2],[alt?"copy":"fill",alt?1:3]]);
a.deepEqual(x.writes,[[0x02000080,0x13002040],[0x02000084,0x55bb00aa],
    ...Array.from({length:alt?1:3},(_,i)=>[0x02000100+4*i,0x992c77d0])]);
console.log("PASS "+tool+"/"+kind+" actual linked "+x.forms[0]+" descriptor order, control and return");
JS
        fi
    done
done
