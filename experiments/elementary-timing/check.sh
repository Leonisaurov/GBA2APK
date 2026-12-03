#!/usr/bin/env bash
# Opt-in diagnostic. A trusted mGBA libretro is the independent oracle.
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "Usage: $0 /path/to/trusted/mgba_libretro.so" >&2; exit 2; }
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd -- "$here/../.." && pwd)
core=$(realpath -e -- "$1")
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" > /dev/null; then
    compiler=("${j}javac" --release 8)
else
    compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8)
fi
work=$(mktemp -d); trap 'rm -rf -- "$work"' EXIT
holdout="$root/java/tests/holdout"
for thumb in 0 1; do
for ram in 0 1; do
    cases=(5:03 5:02 2:03 3:03 4:03)
    if ((ram)); then cases=(0:03 0:02 1:03 1:02 2:03 3:03 4:03); fi
    for pair in "${cases[@]}"; do
        kind=${pair%:*}; region=${pair#*:}
        id="$thumb-$ram-$kind-$region"
        "${arm}as" --defsym "thumb=$thumb" --defsym "ram=$ram" --defsym "target=0x${region}002000" --defsym "kind=$kind" \
            "$here/fixture.s" -o "$work/in.o"
        "${arm}ld" -Ttext 0x08000000 -o "$work/in.elf" "$work/in.o"
        "${arm}objcopy" -O binary "$work/in.elf" "$work/in.gba"
        timeout 15s python3 "$holdout/snapshot_mgba.py" "$core" "$work/in.gba" >"$work/ref-$id"
        node "$root/tools/recompiler.js" "$work/in.gba" 200 --java-dir "$work/g-$id" \
            --no-cartridge --profile "$root/tools/profile-empty.json" --typed-crt --cart-fetch-timing
        if ((ram)); then grep -hF 'g.fetchTick(0x3004000,' "$work/g-$id"/JavaBlock*.java >/dev/null; fi
        rm "$work/in.gba" "$work/in.o" "$work/in.elf"
        if [[ ! -d "$work/common" ]]; then
            "${compiler[@]}" -d "$work/common" "$work/g-$id/"*.java "$root/java/src/com/gba2apk/game/"*.java "$holdout/AotDataWaitProbe.java"
        fi
        "${compiler[@]}" -cp "$work/common" -d "$work/c-$id" "$work/g-$id/"*.java
        timeout 15s "${j}java" -cp "$work/c-$id:$work/common" com.gba2apk.game.AotDataWaitProbe >"$work/java-$id"
    done
done
done
python3 - "$work" <<'PY'
from pathlib import Path
import sys
d=Path(sys.argv[1])

def result(thumb,ram,kind,region):
    id=f"{thumb}-{ram}-{kind}-{region}"
    r=[int(s,16) for s in (d/f"ref-{id}").read_text().split()]
    j=(d/f"java-{id}").read_text().split()
    assert r[9]==int(j[2],16)==(3 if ram else 8),(id,"wrong execution region")
    assert r[5]==0x7c592ab1,(id,"mGBA never completed")
    assert r[1]==int(j[1],16)==(0x33 if kind==1 else 0x5a),(id,"wrong data result")
    return (r[0],int(j[0]))

def diff(a,b):
    return tuple(x-y for x,y in zip(a,b))

for thumb,isa in enumerate(("ARM","Thumb")):
    for ram,execution in enumerate(("GamePak","IWRAM")):
        for kind,label in ([(0,"LDRB"),(1,"STRB")] if ram else [(5,"LDR")]):
            delta=diff(result(thumb,ram,kind,"02"),result(thumb,ram,kind,"03"))
            assert delta==((32 if ram else 80),0),(isa,execution,label,delta)
            print(f"{isa} {execution}: 16 {label} EWRAM vs IWRAM: +{delta[0]} mGBA, +{delta[1]} JVM")
        skipped=result(thumb,ram,2,"03")
        near=result(thumb,ram,3,"03")
        gap=result(thumb,ram,4,"03")
        refill=diff(near,skipped)
        gap_cost=diff(gap,near)
        assert refill==((32 if ram else 96 if thumb else 160),0),(isa,execution,refill)
        assert gap_cost==(0,0 if ram else 32),(isa,execution,gap_cost)
        print(f"{isa} {execution}: 16 taken-next-PC vs skipped: +{refill[0]} mGBA, +{refill[1]} JVM; taken-gap vs taken-next-PC: {gap_cost}")
PY
