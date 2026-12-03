#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 || $# == 2 ]] || { echo 'Usage: check.sh candidate-checkout [pre-feature-checkout]' >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$1" && pwd)
base=
if [[ $# == 2 ]]; then base=$(cd -- "$2" && pwd); fi
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
compiler=("${j}javac" --release 8)
if ! command -v "${j}javac" >/dev/null; then
    compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8)
fi
d=$(mktemp -d); trap 'rm -rf -- "$d"' EXIT
gen() {
    node "$1/tools/recompiler.js" "$d/sample.gba" 160 --java-dir "$2" \
        --profile "$1/tools/profile-empty.json" --no-cartridge --typed-crt "${@:3}"
}
for pre in 0 1; do
for variant in 0 1 2 3 4; do
    id=$pre-$variant
    "${arm}as" --defsym "variant=$variant" --defsym "pre=$pre" "$here/fixture.s" -o "$d/sample.o"
    "${arm}ld" -Ttext 0x08000000 "$d/sample.o" -o "$d/sample.elf"
    "${arm}objcopy" -O binary "$d/sample.elf" "$d/sample.gba"
    gen "$root" "$d/old-$id" --audit "$d/legacy-$id.json"
    gen "$root" "$d/new-$id" --audit "$d/opt-$id.json" --iwram-byte-copy-timing
    node - "$d/legacy-$id.json" "$d/opt-$id.json" "$variant" <<'NODE'
const assert=require("node:assert/strict");
const [a,b,v]=process.argv.slice(2);
assert.deepEqual(require(a).timing,{model:"approximate-block-budget",cycleExact:false});
const admission=require(b).timing;
assert.equal(admission.model,"iwram-arm-byte-copy-retire");
assert.equal(admission.cycleExact,false);
assert.equal(admission.timedSites,Number(v)>=3?0:3);
if(Number(v)!==3)assert.equal(require(b).coverage.typedModels.startupAndMemory.tableDrivenCodeBanks,1);
NODE
    if ((variant>=3)); then
        # Identical code running from ROM, or an installed bank with register aliasing.
        # Both must remain byte-for-byte legacy even when enabling the opt-in.
        diff -qr "$d/old-$id" "$d/new-$id"
    fi
    if [[ $base ]]; then
        gen "$base" "$d/pre-feature-$id"
        diff -qr "$d/pre-feature-$id" "$d/old-$id"
    fi
    if ((variant==4)); then
        # Compile-only negative: its count register also holds the store address.
        echo "PASS pre=$pre variant=$variant: register alias rejected in an installed bank"
        rm "$d/sample.gba"
        continue
    fi
    if ((pre==0 && variant==0)); then
        for extra in --cart-fetch-timing --cpu-checkpoints; do
            if gen "$root" "$d/rejected-${extra#--}" --iwram-byte-copy-timing "$extra" >"$d/rejection" 2>&1; then
                echo "Conflicting model admitted: $extra" >&2; exit 1
            fi
            grep -F -- '--iwram-byte-copy-timing requiere' "$d/rejection" >/dev/null
        done
    fi
    rm "$d/sample.gba"
    if [[ ! -d "$d/common" ]]; then
        "${compiler[@]}" -d "$d/common" "$d/old-$id/"*.java \
            "$root/java/src/com/gba2apk/game/"*.java "$root/java/tests/holdout/AotDataWaitProbe.java"
    fi
    for policy in old new; do
        "${compiler[@]}" -cp "$d/common" -d "$d/cls-$policy-$id" "$d/$policy-$id/"*.java
        timeout 15s "${j}java" -cp "$d/cls-$policy-$id:$d/common" \
            com.gba2apk.game.AotDataWaitProbe >"$d/out-$policy-$id"
    done
    if ((variant!=0)); then diff -u "$d/out-old-$id" "$d/out-new-$id"; fi
    python3 - "$d/out-old-$id" "$d/out-new-$id" "$variant" <<'PY'
from pathlib import Path
import sys
a,b=(Path(x).read_text().split() for x in sys.argv[1:3])
v=int(sys.argv[3])
assert a[1:]==b[1:]==["0000005a",f"{8 if v==3 else 3:08x}"],(v,a,b)
assert int(b[0])-int(a[0])==(5 if v==0 else 0),(v,a,b)
PY
    printf 'PASS pre=%s variant=%s: canonical-only timing; legacy data unchanged\n' "$pre" "$variant"
done
done
