#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 4 ]] || { echo "Uso: $0 fabrica.apk archivo.gba perfil.json máximo-de-bloques" >&2; exit 2; }
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
rom=$(realpath -e -- "$2"); profile=$(realpath -e -- "$3")
export RECOMP_BLOCKS="$4" GBA2APK_COMPARE_PROFILE="$profile"
export GBA2APK_FACTORY_EMIT_ONLY="$tmp/rhino"
node "$root/tools/recompiler.js" "$rom" "$4" --java-dir "$tmp/node" --profile "$profile"
"$root/factory/test.sh" "$1" "$tmp/unused.apk" "$rom"
diff -qr "$tmp/node" "$tmp/rhino/out"
echo "PASS: las clases Java emitidas por Node y la fábrica Rhino son idénticas"
