#!/usr/bin/env bash
set -euo pipefail; umask 077
r=$1; core=$2; here=$(cd "$(dirname "$0")" && pwd)
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j=${JAVA_HOME:+$JAVA_HOME/bin/}
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
for v in 1 2 3 4 5 6; do
  "${a}as" --defsym horizon=1280 --defsym slow_clock=0 --defsym arm1=1 --defsym arm2=1 --defsym reverse=0 --defsym lifecycle="$v" "$here/lifecycle.s" -o "$d/probe.o"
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
import sys
d=Path(sys.argv[1])
# DMA1/2 source delta, IF, whether the routed A path produced a nonzero sample.
refs={1:(0,0,0,False),2:(0,16,0x400,True),3:(0,32,0x400,False),4:(0,16,0x400,True),5:(0,16,0x400,True),6:(0,16,0x400,True)}
for k,expected in refs.items():
 s,t,h,peak,c1,c2,irq=(d/f"{k}.ref").read_text().split()
 cur=lambda x,base: 0 if not int(x,16) else int(x,16)-base
 assert (cur(c1,0x03001000),cur(c2,0x03001200),int(irq,16),int(peak)>0)==expected,k
 assert int(s,16)==32 and 1280<=int(t,16)<=1312 and int(h,16)==0x7c592ab1
 line=(d/f"{k}.jvm").read_text()
 assert "pos=16/0 reads=4/0 IF=0200" in line and "peak=7168" in line
print("PASS six pinned DMA ownership lifecycle discriminators; Java mismatch expected and not repaired")
PY
