#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
[[ $# == 1 ]]||{ echo "Uso: $0 directorio-con-flash128.gba-flash64.gba-sram.gba";exit 2; }
dir=$(realpath -e "$1")
(
 cd "$dir"
 sha256sum -c <<'HASH'
9ac50e51d3ce4209dbdf85e472e70c067d5827e9af1bb3e707f6bd9059d5f0c6  flash128.gba
7e2aa32e943aedde88bd750eadcdbf55152d3a1ec61385011b7f15cd85b07c02  flash64.gba
a37ad99c31e3f805eb05a00e498b65bd78e6f43a0a139cd695bea1f88229af2c  sram.gba
HASH
)
for kind in flash128 flash64 sram; do
  case "$kind" in flash128) pc=08000c4c;; flash64) pc=08000ac8;; sram) pc=08000470;; esac
  result=$("$root/java/test.sh" --rom "$dir/$kind.gba" "$root/tools/profile-empty.json" 24)
  grep -Eq "^FRAME 24 PC=$pc .* R12=0 " <<< "$result" ||
    { printf 'FAIL %s: no llegó al PC terminal con código de éxito\n' "$kind" >&2; exit 1; }
  printf 'PASS jsmolka %s: PC terminal %s y código de prueba 0\n' "$kind" "$pc"
done
