#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
source="$root/java/tests/holdout"
[[ $# = 1 ]] || { echo 'Usage: check-irq-timer-mmio-boundaries.sh TRUSTED_MGBA_LIBRETRO' >&2; exit 2; }
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8);fi
for negative in 0 1;do
    "${a}as" --defsym "overwrite_base=$negative" --defsym use_half=0 --defsym timer_base_arg=0x04000100 "$source/irq-timer-mmio-boundary.s" -o "$d/guest.o"
    "${a}ld" -Ttext 0x08000000 "$d/guest.o" -o "$d/guest.elf"
    "${a}objcopy" -O binary "$d/guest.elf" "$d/guest.gba"
    for tag in first_store last_store;do
        addr=$("${a}nm" "$d/guest.elf"|awk -v tag="$tag" '$3==tag{print $1}')
        printf 'case 0x%x:\n' "$((16#$addr|1))" >> "$d/keys-$negative"
    done
    timeout 15s python3 "$source/snapshot_mgba.py" "$1" "$d/guest.gba" | cut -d' ' -f1-4 > "$d/ref-$negative"
    for variant in paired cut;do
        flag=(); [[ $variant == paired ]] || flag+=(--irq-timer-mmio-boundaries)
        gen="$d/j-$negative-$variant"; classes="$d/c-$negative-$variant"
        node "$root/tools/recompiler.js" "$d/guest.gba" 90 --java-dir "$gen" --no-cartridge \
            --profile "$root/tools/profile-empty.json" --cart-fetch-timing "${flag[@]}"
        while IFS= read -r key;do
            if [[ $negative == 0 && $variant == cut ]];then grep -Fq "$key" "$gen"/JavaBlock*.java
            else ! grep -Fq "$key" "$gen"/JavaBlock*.java;fi
        done < "$d/keys-$negative"
    done
    if [[ $negative == 1 ]];then diff -r "$d/j-1-paired" "$d/j-1-cut";fi
    rm "$d/guest.gba"
    for variant in paired cut;do
        gen="$d/j-$negative-$variant"; classes="$d/c-$negative-$variant"
        "${compiler[@]}" -d "$classes" "$gen/"*.java "$root/java/src/com/gba2apk/game/"*.java "$source/IrqTimerMmioBoundaryProbe.java"
        GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -cp "$classes" com.gba2apk.game.IrqTimerMmioBoundaryProbe > "$d/result-$negative-$variant"
    done
done
# Additional static controls for a proved read/STRH and unproved aliases.
for base in 0x04000100 0x04000101 0x04000110;do
    "${a}as" --defsym overwrite_base=0 --defsym use_half=1 --defsym "timer_base_arg=$base" "$source/irq-timer-mmio-boundary.s" -o "$d/guest.o"
    "${a}ld" -Ttext 0x08000000 "$d/guest.o" -o "$d/guest.elf"
    "${a}objcopy" -O binary "$d/guest.elf" "$d/guest.gba"
    gen="$d/static-$base"
    node "$root/tools/recompiler.js" "$d/guest.gba" 90 --java-dir "$gen" --no-cartridge \
        --profile "$root/tools/profile-empty.json" --cart-fetch-timing --irq-timer-mmio-boundaries
    for tag in first_store sample_timer last_store;do
        addr=$("${a}nm" "$d/guest.elf"|awk -v tag="$tag" '$3==tag{print $1}')
        key=$(printf 'case 0x%x:' "$((16#$addr|1))")
        if [[ $base == 0x04000100 ]];then grep -Fq "$key" "$gen"/JavaBlock*.java
        else ! grep -Fq "$key" "$gen"/JavaBlock*.java;fi
    done
done
if node "$root/tools/recompiler.js" "$d/guest.gba" 90 --java-dir "$d/unsupported-config" \
    --no-cartridge --cart-fetch-timing --irq-timer-mmio-boundaries --irq-scalar-boundaries >/dev/null 2>&1;then
    echo 'cannot combine experimental strategies' >&2
    exit 1
fi
python3 - "$d" <<'PY'
from pathlib import Path
import sys
p=Path(sys.argv[1])
def get(f):
    a,b,c,v,*t=(p/f).read_text().split()
    return int(a,16),int(b,16),int(c,16),int(v,16),*(int(x) for x in t)
ref=get('ref-0')
joined=get('result-0-paired')
cut=get('result-0-cut')
print("mGBA / JVM joined / JVM cut:",ref,joined,cut)
assert ref[0]==10 and 0<ref[1]<10 and ref[2:4]==(1,0),ref
assert joined[:4]==(10,10,1,128) and joined[4]==joined[5] and joined[4]>=0,joined
assert cut[0]==10 and 0<cut[1]<=10 and cut[2:4]==(1,0) and 0<=cut[4]<cut[5],cut
assert get('result-1-paired')==get('result-1-cut'), 'uncertified pointer must not be split'
print("PASS: recognized timer boundaries expose IRQ before the second store; no exact timing parity claimed")
PY
