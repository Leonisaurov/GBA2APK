#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
root=$(cd -- "$here/../.." && pwd)
tool="${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}"
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
"$tool"as -mcpu=arm7tdmi --defsym AUDIT_LITERAL_TUPLE=1 -o "$d/guest.o" "$here/fixture.s"
"$tool"ld -T "$here/fixture.ld" -o "$d/guest.elf" "$d/guest.o"
"$tool"objcopy -O binary "$d/guest.elf" "$d/guest.gba"
args=("$d/guest.gba" 400 --profile "$root/tools/profile-empty.json" --typed-crt --no-cartridge)
node "$root/tools/recompiler.js" "${args[@]}" --java-dir "$d/plain"
node "$root/tools/recompiler.js" "${args[@]}" --java-dir "$d/audited" --audit "$d/report.json"
diff -qr "$d/plain" "$d/audited"
node - "$d/report.json" <<'JS'
const a=require("node:assert/strict");
const d=require(process.argv[2]).armPostPreStartupCandidates;
a.equal(d.truncated,false);
a.equal(d.rows.length,1);
a.equal(d.rows[0].destination,0x03000100);
a.equal(d.rows[0].bytes,12);
a.equal(d.rows[0].ownership,"unproved");
console.log("PASS linked ARM startup emitted a bounded diagnostic only; Java byte-identical");
JS
