#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "Uso: $0 fabrica.apk | --fixtures-only" >&2; exit 2; }
[[ $1 != --* || $1 == --fixtures-only ]] || { echo "Opción no reconocida: $1" >&2; exit 2; }
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
node - "$d" <<'NODE'
const fs=require("node:fs"),d=process.argv[2];
function gba(){
  const b=Buffer.alloc(2048);
  b.writeUInt32LE(0xea00007e,0); b[0xb2]=0x96;
  return b;
}
const simple=gba();
simple.writeUInt32LE(0xe3a0002a,0x200); // mov r0,#42
simple.writeUInt32LE(0xeafffffe,0x204); // loop without cart data
fs.writeFileSync(d+"/unprofiled.gba",simple);
simple[simple.length-1]=1;              // another SHA, same logic
fs.writeFileSync(d+"/unprofiled-alt.gba",simple);
const opaque=gba();
opaque.writeUInt32LE(0xe59f000c,0x200); // literal address of data
opaque.writeUInt32LE(0xe5901000,0x204); // unconverted read through address
opaque.writeUInt32LE(0xeafffffe,0x208);
opaque.writeUInt32LE(0x08000600,0x214);
opaque.writeUInt32LE(0x1337face,0x600);
fs.writeFileSync(d+"/opaque.gba",opaque);
NODE
node "$root/java/tests/fixture.js" "$d/demo-new-hash.gba"
node -e 'const fs=require("node:fs"),p=process.argv[1],b=fs.readFileSync(p);b[b.length-1]^=1;fs.writeFileSync(p,b)' "$d/demo-new-hash.gba"
node "$root/tools/tests/copied-interworking-boot.js" "$d/copied-bridge.gba"
node "$root/tools/tests/crt-resource-audit.js" "$d/crt-catalog.gba"
node "$root/tools/tests/record-cursor-fixture.js" "$d"
node "$root/tools/tests/mono-glyph-fixture.js" "$d"
node "$root/tools/tests/local-arm-dispatch-fixture.js" "$d"
node "$root/tools/tests/local-thumb-dispatch-fixture.js" "$d"
node "$root/tools/tests/bios-visual-fixture.js" "$d"
node "$root/tools/tests/irq-bootstrap-fixture.js" "$d"
node "$root/tools/tests/cpuset-bank-audit.js" "$d"
names=(unprofiled unprofiled-alt demo-new-hash copied-bridge crt-catalog records-0 records-2 records-3 records-4
  font-0 font-1 text-0 text-1 local-0 local-1 local-2 local-3 local-4 thumb-local-{0..11} bios-{0..41}
  irq-boot-{0..1} cpuset-bank-{0..1})
for name in "${names[@]}" opaque; do
  [[ -s "$d/$name.gba" ]] || { echo "Falta el fixture sintético: $name" >&2; exit 1; }
done
cmp -s "$d/unprofiled.gba" "$d/unprofiled-alt.gba" && { echo "Las dos entradas sin perfil son iguales" >&2; exit 1; }
if [[ $1 == --fixtures-only ]]; then
  echo "PASS: ${#names[@]} entradas positivas y una negativa generadas; no se creó ni se firmó ningún APK"
  exit 0
fi
GBA2APK_FACTORY_DETACHED=0 bash "$root/factory/test.sh" "$1" "$d/stock.apk"
export GBA2APK_FACTORY_DETACHED=1
bash "$root/factory/test.sh" "$1" "$d/detached.apk"
for name in "${names[@]}"; do
  bash "$root/factory/test.sh" "$1" "$d/$name.apk" "$d/$name.gba"
  cmp <(unzip -Z1 "$d/$name.apk" | sort) <(printf 'AndroidManifest.xml\nclasses.dex\n')
done
if bash "$root/factory/test.sh" "$1" "$d/opaque.apk" "$d/opaque.gba" >"$d/opaque.log" 2>&1;then
  echo 'Una lectura sin traducir no debe producir APK' >&2;exit 1
fi
grep -aF 'lectura de cartucho no traducida: 0x8000600' "$d/opaque.log"
test ! -e "$d/opaque.apk"
echo 'PASS Fábrica con y sin ROM: firmas, entradas sin perfil y rechazo sin fallback'
