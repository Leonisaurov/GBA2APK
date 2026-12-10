#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "${GBA2APK_ROOT:-$self/../..}")
d=$(mktemp -d "$1/retained-ir.XXXXXX"); trap 'rm -rf "$d"' EXIT
tools="$d/tools"; mkdir "$tools"
for f in "$root/tools/"*; do [[ ${f##*/} == recompiler.js || ${f##*/} == generated ]] || ln -s "$f" "$tools/"; done
ln -s "$self/../thumb-effect-ir/effects.js" "$tools/retained-effects.js"
node "$self/overlay.js" "$root/tools/recompiler.js" "$tools/recompiler.js"
python3 - "$self/../retained-scheduler-aot/guest.s" "$d" <<'PY'
import pathlib,sys
s=pathlib.Path(sys.argv[1]).read_text()
d=pathlib.Path(sys.argv[2])
p=s.index(' ldr r2,[r4]\n',s.index('separator:'))
clean=s[:p]+' b schedule\n'+s[s.index('schedule:\n',p):]
(d/'clean.s').write_text(clean)
needle=' b schedule\nschedule:\n'
assert clean.count(needle)==1
old=' str r1,[r0]\n b separator'
assert clean.count(old)==1
(d/'byte.s').write_text(clean.replace(old,' strb r1,[r0]\n b separator'))
old_load=' ldr r1,[r0]\n ldr r2,=finish+1'
assert clean.count(old_load)==1
(d/'wrong-lane.s').write_text(clean.replace(old_load,' ldr r1,[r0,#4]\n ldr r2,=finish+1'))
(d/'unknown-branch.s').write_text(clean.replace(needle,' bx r3\nschedule:\n'))
(d/'escaped.s').write_text(clean.replace(needle,' ldr r3,=0x02043100\n str r3,[r4,#24]\n'+needle))
PY
arm=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}
for n in clean escaped byte wrong-lane unknown-branch; do
 "${arm}as" "$d/$n.s" -o "$d/$n.o"
 "${arm}ld" -Ttext 0x08000000 "$d/$n.o" -o "$d/$n.elf"
 "${arm}objcopy" -O binary "$d/$n.elf" "$d/$n.gba"
 timeout 25s node "$tools/recompiler.js" "$d/$n.gba" 80 --java-dir "$d/$n" --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$n.json"
done
node "$root/tools/recompiler.js" "$d/clean.gba" 80 --java-dir "$d/plain" --profile "$root/tools/profile-empty.json" --no-cartridge
diff -qr "$d/plain" "$d/clean"
node "$self/compare.js" "$d"

node "$self/seal-test.js" "$d"
