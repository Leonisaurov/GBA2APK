#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
[[ $# == 1 ]]||{ echo "Uso: $0 directorio-con-arm.gba-thumb.gba-memory.gba" >&2;exit 2; }
dir=$(realpath -e "$1")
(
 cd "$dir"
 sha256sum -c <<'HASH'
77ee88662552bdc885c1080c0172ff119d54db791bd73b21808cf1ff1fe5b40e  arm.gba
b5cb2291df4ab314b31c598acd9bff2ccfa0b38efff29daadfe97422ce369b67  thumb.gba
21024fb6aae6343f5f0466dd54e3149de1fbeb23f78e7d85a015c983684d2f87  memory.gba
HASH
)
for kind in arm thumb memory; do
  case "$kind" in
    arm) profile="$root/java/tests/profiles/jsmolka-arm.json"; match='PC=08001ec4 .* R12=0 ';;
    thumb) profile="$root/java/tests/profiles/jsmolka-thumb.json"; match='PC=08000aac .* R7=0 ';;
    memory) profile="$root/tools/profile-empty.json"; match='PC=080004c8 .* R12=0 ';;
  esac
  result=$("$root/java/test.sh" --rom "$dir/$kind.gba" "$profile" 2)
  printf '%s\n' "$result"
  grep -Eq "^FRAME 2 $match" <<< "$result" ||
    { printf 'FAIL jsmolka %s: no llegó al bucle final con código 0\n' "$kind" >&2; exit 1; }
  printf 'PASS jsmolka %s: bucle final y código de prueba 0\n' "$kind"
done
