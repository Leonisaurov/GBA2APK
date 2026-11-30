#!/usr/bin/env bash
# Diagnostic only: a clean exit is not a successful title screen or playthrough.
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
[[ $# == 3 || $# == 4 ]]||{ echo "Uso: $0 ROM.gba directorio-nuevo cuadros [perfil.json]" >&2;exit 2;}
rom=$(realpath -e "$1")
out=$(realpath -m -- "$2")
frames="$3"
profile=$(realpath -e -- "${4:-$root/tools/profile-firered.json}")
mkdir -m 700 -- "$out"
(
 cd "$out"
 sha256sum "$rom" | cut -d' ' -f1 > rom.sha256
 printf '%s\n' 'Captura diagnóstica: requiere revisión visual e interacción antes de aprobar.' > status.txt
)
set +e
bash "$root/java/test.sh" --rom "$rom" "$profile" "$frames" "$out/last-frame.ppm" > "$out/run.log" 2>&1
rc=$?
set -e
if [[ $rc == 0 ]]; then
    echo "Ejecución completó los cuadros solicitados; no acredita jugabilidad." >> "$out/status.txt"
else
    echo "FALLO: revisar run.log antes de declarar avance." >> "$out/status.txt"
fi
exit "$rc"
