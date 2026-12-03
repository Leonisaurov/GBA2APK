#!/usr/bin/env bash
set -euo pipefail; umask 077
r=$1; core=$2; here=$(cd "$(dirname "$0")" && pwd)
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j=${JAVA_HOME:+$JAVA_HOME/bin/}
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
for v in 100 010 110 111; do
  "${a}as" --defsym horizon=1280 --defsym slow_clock=0 --defsym arm1="${v:0:1}" --defsym arm2="${v:1:1}" --defsym reverse="${v:2:1}" "$here/guest.s" -o "$d/probe.o"
  "${a}ld" -Ttext 0x08000000 "$d/probe.o" -o "$d/probe.elf"
  "${a}objcopy" -O binary "$d/probe.elf" "$d/probe.gba"
  printf 'mGBA %s ' "$v"; python3 -B "$here/ref.py" "$core" "$d/probe.gba" | tee "$d/$v.ref"
  node "$r/tools/recompiler.js" "$d/probe.gba" 96 --java-dir "$d/$v-gen" --profile "$r/tools/profile-empty.json" --no-cartridge --cart-fetch-timing >/dev/null 2>&1
  rm "$d/probe.gba"
  "${j}javac" -source 8 -target 8 -Xlint:-options -d "$d/$v-cls" "$d/$v-gen/"*.java "$r/java/src/com/gba2apk/game/"*.java "$here/Probe.java"
  printf 'JVM  %s ' "$v"; "${j}java" -cp "$d/$v-cls" com.gba2apk.game.Probe | tee "$d/$v.jvm"
done
python3 -B - "$d" <<'PY'
from pathlib import Path
import re,sys
d=Path(sys.argv[1])
refs={"100":(16,0,0x200),"010":(0,16,0x400),"110":(0,16,0x400),"111":(16,0,0x200)}
jvms={**refs,"110":(16,0,0x200)}
for k,expected in refs.items():
 s,t,h,peak,c1,c2,irq=(d/(k+".ref")).read_text().split()
 assert int(s,16)==32 and 1280<=int(t,16)<=1312 and int(h,16)==0x7c592ab1 and int(peak)>0
 cur=lambda x,base: 0 if not int(x,16) else int(x,16)-base
 assert (cur(c1,0x03001000),cur(c2,0x03001200),int(irq,16))==expected
 match=re.fullmatch(r"cycles=(\d+) pos=(\d+)/(\d+) reads=(\d+)/(\d+) IF=([0-9a-f]+) peak=(\d+)\n",(d/(k+".jvm")).read_text())
 t,a,b,p,q,irq,peak=[int(v,16 if i==5 else 10) for i,v in enumerate(match.groups())]
 assert 1280<=t<=1312 and peak>0 and (a,b,irq)==jvms[k] and (p*4,q*4)==(a,b)
assert refs["110"]!=jvms["110"]
print("PASS pinned two-writer ownership discriminator; known Java mismatch is asserted, not fixed")
PY
