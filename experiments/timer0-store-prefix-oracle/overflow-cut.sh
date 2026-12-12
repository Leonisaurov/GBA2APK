#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
: "${ARM_PREFIX:?absolute GNU ARM binutils prefix}" "${MGBA_CORE:?trusted stock mGBA 0.10.5 libretro}"
java="${JAVA_HOME:+$JAVA_HOME/bin/}java"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
build() {
    local bank=$1 period=$2 irq=$3 stem=$4
    "${ARM_PREFIX}as" --defsym SAMPLE_CUT=1 --defsym "T32=$thumb" --defsym "CFG=$wait" \
      --defsym MIXED=1 --defsym ALIAS=0 --defsym PAIRS=8 --defsym WRAM=0 \
      --defsym "STORE_IWRAM=$bank" --defsym "LOAD_IWRAM=$bank" --defsym MODE=3 --defsym WIDTH=4 \
      --defsym "OVERFLOW_WAIT=$period" --defsym "OVERFLOW_IRQ=$irq" "$here/boot.s" -o "$stem.o"
    "${ARM_PREFIX}ld" -T "$here/../compiler-holdout-memmove/layout.ld" "$stem.o" -o "$stem.elf"
    "${ARM_PREFIX}objcopy" -O binary "$stem.elf" "$stem.gba"
}
native() { python3 "$here/reference.py" "$MGBA_CORE" "$1.gba" 3 4 0 0 if; }
cases=0
extra=()
[[ $# -le 1 ]] || exit 64
case "${1:-}" in
    "") ;;
    --workram-beat-accounting) extra+=("$1");;
    *) exit 64;;
esac
for thumb in 0 1; do for wait in 0 20; do
    dir="$tmp/$thumb-$wait"; mkdir "$dir"
    build 1 0 0 "$dir/fast"
    build 0 0 0 "$dir/slow"
    read -r fast clear1 < <(native "$dir/fast")
    read -r slow clear2 < <(native "$dir/slow")
    # Eight groups: two halfword and two word beats per group.
    [[ $clear1 == 0 && $clear2 == 0 && $((slow-fast)) == $((8*(2*(3-1)+2*(6-1)))) ]]
    period=$(((slow+fast)/2))
    for case in fast slow disabled; do
        stem="$dir/$case-live"
        bank=0 irq=1 expected=$((65536-period+slow%period)) expected_if=8
        case "$case" in
            fast) bank=1; expected=$((65536-period+fast)); expected_if=0;;
            disabled) irq=0; expected_if=0;;
        esac
        build "$bank" "$period" "$irq" "$stem"
        sym() { "${ARM_PREFIX}nm" "$stem.elf" | awk -v tag="$1" '$3==tag{print $1}'; }
        payload=$(sym payload); start=$(sym timed_begin); sample=$(sym timed_end); end=$(sym done)
        "${ARM_PREFIX}objdump" -d --start-address="0x$payload" --stop-address="0x$end" "$stem.elf" | tail -n+3 >"$stem.op"
        if [[ "$case" != fast ]]; then cmp "$dir/fast-live.op" "$stem.op"; fi
        actual=$(native "$stem")
        [[ "$actual" == "$expected $expected_if" ]] || {
            echo "native threshold mismatch $thumb/$wait/$case $actual vs $expected $expected_if" >&2; exit 1; }
        node "$repo/tools/recompiler.js" "$stem.gba" 4096 --java-dir "$stem-out" \
           --profile "$repo/tools/profile-empty.json" --no-cartridge --audit "$stem.json" \
           --cart-fetch-timing --irq-timer-mmio-boundaries --irq-mixed-timer-prefix "${extra[@]}" >"$stem.log" 2>&1 || { cat "$stem.log" >&2; exit 1; }
        node - "$stem.json" "${#extra[@]}" <<'NODE'
const a=require(process.argv[2]),assert=require("node:assert/strict");
assert.deepEqual(a.timing,{model:"unbuffered-cart-fetch",cycleExact:false});
assert.equal(a.budgetReached,false);
assert.equal(a.findings.missingStaticEdges,0);
assert.equal(a.findings.unloweredSites,0);
assert.equal(a.workramBeatAccounting?.deviceRetirement,process.argv[3]==="1"?"legacy-block-boundary":undefined);
NODE
        key=$(printf '%x' "$((0x$sample | thumb))")
        grep -qE "^case 0x$key:" "$stem-out"/JavaBlock*.java
        rm -- "$stem.gba" "$stem.elf" "$stem.o"
        "$java" -Xmx256m -XX:ActiveProcessorCount=2 -m jdk.compiler/com.sun.tools.javac.Main \
            -source 8 -target 8 -d "$stem-classes" "$stem-out/"*.java \
            "$repo/java/src/com/gba2apk/game/"*.java "$here/MixedTimerProbe.java" >"$stem.javac" 2>&1 || { cat "$stem.javac" >&2; exit 1; }
        result=$(GBA2APK_REQUIRE_DETACHED=1 "$java" -Xmx96m -cp "$stem-classes" com.gba2apk.game.MixedTimerProbe 0 "$start" "$end" if)
        printf 'thumb=%s waitcnt=%02x %s period=%s stock=(%s) scoped-Java=(%s)\n' "$thumb" "$wait" "$case" "$period" "$actual" "$result"
        printf '%s\n' "$result" >"$stem.java"
        if [[ $cases == 0 && ${#extra[@]} != 0 ]]; then
            "$java" -Xmx96m -cp "$stem-classes" com.gba2apk.game.MixedTimerProbe guards
        fi
        cases=$((cases+1))
    done
    if [[ ${#extra[@]} != 0 ]]; then
        read -r jtFast jfFast <"$dir/fast-live.java"
        read -r jtSlow jfSlow <"$dir/slow-live.java"
        read -r jtOff jfOff <"$dir/disabled-live.java"
        usedFast=$((jtFast-(65536-period)))
        usedSlow=$((period+jtSlow-(65536-period)))
        [[ $jfFast == 0 && $jfSlow == 8 && $jfOff == 0 && $jtOff == "$jtSlow" &&
           $((usedSlow-usedFast)) == "$((slow-fast))" &&
           $((fast-usedFast)) == "$((slow-usedSlow))" ]]
        continue
    fi
    # Diagnostic for the current opt-in gap, not a statement of parity.
    cmp "$dir/fast-live.java" "$dir/slow-live.java"
    cmp "$dir/slow-live.java" "$dir/disabled-live.java"
    read -r java_ticks java_if <"$dir/slow-live.java"
    seq_wait=$((wait == 0 ? 3 : 2))
    first_wait=$((wait == 0 ? 5 : 4))
    fetch_only=$(((8*6+2)*(2-thumb)*seq_wait + first_wait-seq_wait))
    [[ $java_if == 0 && $java_ticks == $((65536-period+fetch_only)) ]]
done; done
if [[ ${#extra[@]} == 0 ]]; then
    printf 'PASS %s native threshold and detached functional receipts; EWRAM data-beat overflow is missed by fetch-only opt-in\n' "$cases"
else
    printf 'PASS %s native threshold and detached functional receipts; relative costs/IF recovered, absolute counter not claimed\n' "$cases"
fi
