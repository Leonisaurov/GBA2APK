#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
: "${ARM_PREFIX:?absolute GNU ARM binutils prefix}" "${MGBA_CORE:?trusted stock mGBA 0.10.5 libretro}"
java="${JAVA_HOME:+$JAVA_HOME/bin/}java"
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
layout="$here/../compiler-holdout-memmove/layout.ld"
rows=0
cut="${1:-}"
[[ -z $cut || $cut == --sample-cut ]] && [[ $# -le 1 ]] || exit 64
for thumb in 0 1; do for waitcnt in 0 20; do for order in 1 2; do
    d="$work/$thumb-$waitcnt-$order"; mkdir "$d"
    # The second ordered version deliberately loads from the same word
    # that it stores; the first reads a separately seeded IWRAM lane.
    case "$order" in
        1) count=8; store=0; load=1; alias=0;;
        2) count=16; store=0; load=0; alias=1;;
    esac
    cut_args=(); if [[ "$cut" ]]; then cut_args+=(--defsym SAMPLE_CUT=1); fi
    "${ARM_PREFIX}as" "${cut_args[@]}" --defsym "T32=$thumb" --defsym "CFG=$waitcnt" --defsym "MIXED=$order" \
        --defsym "ALIAS=$alias" --defsym "PAIRS=$count" --defsym WRAM=0 \
        --defsym "STORE_IWRAM=$store" --defsym "LOAD_IWRAM=$load" --defsym WIDTH=4 --defsym MODE=3 \
        "$here/boot.s" -o "$d/cart.o"
    "${ARM_PREFIX}ld" -T "$layout" "$d/cart.o" -o "$d/cart.elf"
    "${ARM_PREFIX}objcopy" -O binary "$d/cart.elf" "$d/cart.gba"
    "${ARM_PREFIX}objdump" -d "$d/cart.elf" >"$d/cart.dis"
    "${ARM_PREFIX}nm" "$d/cart.elf" >"$d/cart.sym"
    nm_addr() { awk -v k="$1" '$3 == k { print $1 }' "$d/cart.sym"; }
    payload=$(nm_addr payload); start=$(nm_addr timed_begin); sample=$(nm_addr timed_end); done_pc=$(nm_addr done)
    payload_key=$(printf '%x' "$((0x$payload | thumb))")
    sample_key=$(printf '%x' "$((0x$sample | thumb))")
    native=$(python3 "$here/reference.py" "$MGBA_CORE" "$d/cart.gba" 3 4 0 "$alias")
    [[ $native -gt 0 ]]
    if [[ ! "$cut" ]]; then
        modeled=$(python3 "$here/mixed-manifest.py" "$d/cart.dis" "$thumb" 0 "$waitcnt" "$store" "$load")
        [[ $native == "$modeled" ]]
    fi
    for mode in default scoped; do
        flags=()
        timing=approximate-block-budget
        if [[ $mode == scoped ]]; then
            flags+=(--cart-fetch-timing --irq-timer-mmio-boundaries --irq-mixed-timer-prefix)
            timing=unbuffered-cart-fetch
        fi
        node "$repo/tools/recompiler.js" "$d/cart.gba" 4096 --java-dir "$d/$mode" \
            --profile "$repo/tools/profile-empty.json" --no-cartridge --audit "$d/$mode.audit.json" \
            "${flags[@]}" >"$d/translate.log" 2>&1 || { cat "$d/translate.log" >&2; exit 1; }
        node - "$d/$mode.audit.json" "$timing" <<'NODE'
const a=require(process.argv[2]),assert=require("node:assert/strict");
assert.deepEqual(a.timing,{model:process.argv[3],cycleExact:false});
assert.equal(a.budgetReached,false);
assert.equal(a.findings.missingStaticEdges,0);
assert.equal(a.findings.unloweredSites,0);
NODE
        grep -qE "^case 0x$payload_key:" "$d/$mode"/JavaBlock*.java
        if [[ "$cut" ]]; then
            grep -qE "^case 0x$sample_key:" "$d/$mode"/JavaBlock*.java
        elif grep -qE "^case 0x$sample_key:" "$d/$mode"/JavaBlock*.java; then
            echo "timer read now has a separate dispatch entry; revisit witness" >&2
            exit 1
        fi
        "$java" -Xmx256m -XX:ActiveProcessorCount=2 -m jdk.compiler/com.sun.tools.javac.Main \
            -source 8 -target 8 -d "$d/classes-$mode" "$d/$mode/"*.java \
            "$repo/java/src/com/gba2apk/game/"*.java "$here/MixedTimerProbe.java" \
            >"$d/javac.log" 2>&1 || { cat "$d/javac.log" >&2; exit 1; }
    done
    # Neither Java run can consult the authored cartridge or its executable.
    rm -- "$d/cart.gba" "$d/cart.elf" "$d/cart.o"
    default=$(GBA2APK_REQUIRE_DETACHED=1 "$java" -Xmx96m -cp "$d/classes-default" com.gba2apk.game.MixedTimerProbe "$alias" "$start" "$done_pc")
    scoped=$(GBA2APK_REQUIRE_DETACHED=1 "$java" -Xmx96m -cp "$d/classes-scoped" com.gba2apk.game.MixedTimerProbe "$alias" "$start" "$done_pc")
    if [[ "$cut" ]]; then
        # The emitted block fetches the enable store, all mixed instructions,
        # and the branch. The BX into the payload makes its first beat nonsequential.
        seq_wait=$((waitcnt == 0 ? 3 : 2))
        first_wait=$((waitcnt == 0 ? 5 : 4))
        fetch_only=$(((count*6+2)*(2-thumb)*seq_wait + first_wait-seq_wait))
        if [[ $scoped -ne $fetch_only ]]; then
            echo "scoped charge differs from fetch-only control: scoped=$scoped expected=$fetch_only" >&2; exit 1
        fi
        [[ $default -gt 0 && $scoped -gt 0 && $default -lt $native && $scoped -lt $native ]] || {
            echo "forced dispatch control changed: default=$default scoped=$scoped stock=$native" >&2; exit 1;
        }
    else
        [[ $default == 0 && $scoped == 0 ]] || {
            echo "existing timing gap changed: default=$default scoped=$scoped stock=$native" >&2; exit 1;
        }
    fi
    printf 'thumb=%s wait=%02x order=%s alias=%s cycles mGBA=%s default=%s scoped=%s\n' \
        "$thumb" "$waitcnt" "$order" "$alias" "$native" "$default" "$scoped"
    rows=$((rows + 1))
done; done; done
if [[ "$cut" ]]; then
    printf 'PASS %d native and %d detached receipts; a real sample dispatch seam alone does not recover Timer0 parity\n' "$rows" "$((rows*2))"
else
    printf 'PASS %d native/model and %d detached functional receipts; missing Timer0 scheduling boundary reproduced\n' "$rows" "$((rows*2))"
fi
