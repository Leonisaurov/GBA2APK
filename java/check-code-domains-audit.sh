#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
base=${BASELINE_GBA2APK_ROOT:+$(realpath "$BASELINE_GBA2APK_ROOT")}
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
node "$root/tools/tests/cpuset-bank-audit.js" "$d"
node - "$d" <<'JS'
const fs=require("node:fs"),dir=process.argv[2],cart=Buffer.alloc(0x600);
cart[0xb2]=0x96;cart.writeUInt32LE(0xea00007e,0);cart.writeUInt32LE(0xeafffffe,0x200);
cart.writeUInt16LE(0x2201,0x400);cart.writeUInt16LE(0xe7fe,0x402);
fs.writeFileSync(dir+"/plain.gba",cart);
fs.writeFileSync(dir+"/relift-profile.json",JSON.stringify({seeds:["0x08000401"],preciseRelocation:true,
    relocations:[{rom:"08000400",iwram:"03003580",len:"4",thumb:true}]}));
const bad=fs.readFileSync(dir+"/cpuset-bank-0.gba");
bad.writeUInt16LE(0xbc00,0x408); // empty POP: unknown outgoing path; no admitted/translated bank.
fs.writeFileSync(dir+"/rejected.gba",bad);
JS
for row in plain relift rejected exception-0 exception-1 closed-loop-0 armlit-0; do
    rom="$d/$row.gba"; profile="$root/tools/profile-empty.json"; detached=(--no-cartridge --irq-bootstrap)
    case "$row" in
      relift) rom="$d/plain.gba"; profile="$d/relift-profile.json"; detached=();;
      exception-*|closed-loop-*|armlit-*) rom="$d/cpuset-$row.gba";;
    esac
    args=("$rom" 180 --profile "$profile" "${detached[@]}")
    node "$root/tools/recompiler.js" "${args[@]}" --java-dir "$d/audited-$row" --audit "$d/$row.json"
    node "$root/tools/recompiler.js" "${args[@]}" --java-dir "$d/default-$row"
    diff -rq "$d/audited-$row" "$d/default-$row"
    if [[ -n "$base" ]]; then
        node "$base/tools/recompiler.js" "${args[@]}" --java-dir "$d/previous-$row" --audit "$d/previous-$row.json"
        diff -rq "$d/audited-$row" "$d/previous-$row"
    fi
    node "$root/tools/tests/check-code-domains-report.js" "$root" "$d" "$row" "$rom"
done
echo 'PASS: cartridge, relocation and emitted-bank domains separated; Java identical with/without audit'
