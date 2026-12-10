#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
repo=$(cd -- "${1:?checkout path}" && pwd)
p=${ARM_TOOLCHAIN_PREFIX:-arm-none-eabi-}
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
for t in late early observe safe-prep clobber bad-edge bad-arm; do
 case $t in early) f=EARLY;; observe) f=OBSERVE_R0;; safe-prep) f=PREP_SAFE;; clobber) f=PREP_CLOBBER;; bad-edge) f=BAD_EDGE;; bad-arm) f=BAD_ARM;; *) f=DEFAULT;; esac
 "${p}as" --defsym "$f=1" "$here/closed-arm-copy.s" -o "$d/$t.o"
 "${p}ld" -Ttext=0x08000000 -e _start -o "$d/$t.elf" "$d/$t.o"
 "${p}objcopy" -O binary "$d/$t.elf" "$d/$t.gba"
done
node "$here/inspect.js" "$d" "$repo"
codegen=(--profile "$repo/tools/profile-empty.json" --no-cartridge --typed-crt)
node "$repo/tools/recompiler.js" "$d/late.gba" 120 --java-dir "$d/plain" "${codegen[@]}"
for variant in late observe bad-edge; do
 node "$repo/tools/recompiler.js" "$d/$variant.gba" 120 --java-dir "$d/audit-$variant" \
  "${codegen[@]}" --audit "$d/$variant.json"
done
diff -qr "$d/plain" "$d/audit-late"
node - "$d" <<'JS'
const fs=require("node:fs"),assert=require("node:assert/strict"),d=process.argv[2];
for(const variant of ["late","observe","bad-edge"]){
  const section=JSON.parse(fs.readFileSync(d+"/"+variant+".json","utf8")).literalFreeArmCrt;
  const n=variant==="bad-edge"?0:1;
  assert.deepEqual(section,{
    scope:"diagnostic only; no extra entries, runtime reachability or terminal R0 proof",
    candidates:n,armInstructions:5*n,launcherWitnesses:n,admitted:0,truncated:false,
    obligations:{terminalR0NotProven:n}
  });
  for(const name of fs.readdirSync(d+"/audit-"+variant).filter(x=>x.endsWith(".java")))
    assert(!/\bcase\s+0x0*3000400\b/i.test(fs.readFileSync(d+"/audit-"+variant+"/"+name,"utf8")));
}
console.log("PASS typed-CRT audit is aggregate-only; Java output and uninstalled RAM dispatch unchanged");
JS
if [[ $# == 2 ]]; then
 for variant in late early observe safe-prep; do
  python3 "$repo/tools/tests/compare_mgba.py" "$2" "$d/$variant.gba" "$d/ref-$variant" --frames 3 --capture-frames 3
  python3 - "$d/ref-$variant/frame-0003.ppm" <<'PY'
from pathlib import Path
import sys
rgb=Path(sys.argv[1]).read_bytes().split(b'\n',3)[3][:3]
assert rgb[0]==0 and rgb[1]>=248 and rgb[2]==0, rgb
PY
 done
fi
