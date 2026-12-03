#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
d=$(mktemp -d "$1/scheduler-inspector.XXXXXX"); trap 'rm -rf "$d"' EXIT
python3 - "$self/../retained-scheduler-aot/guest.s" "$d" <<'PY'
import pathlib,sys
src=pathlib.Path(sys.argv[1]).read_text()
out=pathlib.Path(sys.argv[2])
p=src.index(' ldr r2,[r4]\n',src.index('separator:'))
clean=src[:p]+' b schedule\n'+src[src.index('schedule:\n',p):]
needle=' b schedule\nschedule:\n'
assert clean.count(needle)==1
variants={
  'original':src,
  'clean':clean,
  'escape':clean.replace(needle,' ldr r3,=0x02043100\n str r3,[r4,#24]\n'+needle),
  'unknown':clean.replace(needle,' ldr r3,[r4,#24]\n str r3,[r4,#28]\n'+needle),
  'cycle':clean.replace(needle,' b .\nschedule:\n'),
  'rebind':clean.replace(needle,' str r0,[r4,#4]\n'+needle),
}
for n,s in variants.items():
    (out/(n+'.s')).write_text(s)
PY
for v in original clean escape unknown cycle rebind; do
  "${arm}as" "$d/$v.s" -o "$d/$v.o"
  "${arm}ld" -Ttext 0x08000000 "$d/$v.o" -o "$d/$v.elf"
  "${arm}objcopy" -O binary "$d/$v.elf" "$d/$v.gba"
done
node "$self/test.js" "$d"
