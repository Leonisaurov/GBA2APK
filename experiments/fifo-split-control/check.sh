#!/usr/bin/env bash
set -euo pipefail; umask 077
r=$1; core=$2; here=$(cd "$(dirname "$0")" && pwd)
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j=${JAVA_HOME:+$JAVA_HOME/bin/}
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
for v in 00 01 10 11; do
  "${a}as" --defsym horizon=1280 --defsym arm1=1 --defsym arm2=1 --defsym reverse=0 --defsym crossed="${v:0:1}" --defsym clock_b="${v:1:1}" "$here/guest.s" -o "$d/probe.o"
  "${a}ld" -Ttext 0x08000000 "$d/probe.o" -o "$d/probe.elf"
  "${a}objcopy" -O binary "$d/probe.elf" "$d/probe.gba"
  printf 'mGBA %s ' "$v"; python3 -B "$here/ref.py" "$core" "$d/probe.gba" | tee "$d/$v.ref"
  node "$r/tools/recompiler.js" "$d/probe.gba" 96 --java-dir "$d/$v-gen" --profile "$r/tools/profile-empty.json" --no-cartridge --cart-fetch-timing >/dev/null 2>&1
  rm "$d/probe.gba"
  "${j}javac" -source 8 -target 8 -Xlint:-options -d "$d/$v-cls" "$d/$v-gen/"*.java "$r/java/src/com/gba2apk/game/"*.java "$here/Probe.java"
  printf 'JVM  %s ' "$v"; "${j}java" -cp "$d/$v-cls" com.gba2apk.game.Probe | tee "$d/$v.jvm"
done
python3 -B - "$d" <<'PY'
import sys,re
from pathlib import Path
d=Path(sys.argv[1])
for k,var in (("00",1),("01",2),("10",2),("11",1)):
 expected=(16,0,0x200) if var==1 else (0,16,0x400)
 start,t,marker,peak,c1,c2,irq=(d/(k+".ref")).read_text().split()
 assert (int(start,16),int(marker,16))==(32,0x7c592ab1) and 1280<=int(t,16)<=1312 and int(peak)>0
 assert (int(c1,16)-0x03001000,int(c2,16)-0x03001200,int(irq,16))==expected,k
 m=re.fullmatch(r"cycles=(\d+) pos=(\d+)/(\d+) reads=(\d+)/(\d+) IF=([0-9a-f]+) peak=(\d+)\n",(d/(k+".jvm")).read_text())
 t,a,b,n,o,irq,peak=[int(v,16 if x==5 else 10) for x,v in enumerate(m.groups())]
 assert 1280<=t<=1312 and (a,b,irq)==expected and (a,b)==(n*4,o*4) and peak>0,k
print("PASS crossed split FIFO destination routing under independently clocked A/B, mGBA and JVM")
PY
