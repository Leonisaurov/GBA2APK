#!/usr/bin/env bash
# A cold runtime probe, not a compatibility certification.
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
[[ $# == 3 || $# == 4 ]] || {
  echo "Uso: $0 entrada.gba directorio-nuevo cuadros [perfil.json]" >&2;exit 2;
}
rom=$(realpath -e -- "$1"); out=$(realpath -m -- "$2"); frames="$3"
[[ "$frames" =~ ^[0-9]{1,5}$ ]] && (( 10#$frames >= 1 && 10#$frames <= 12000 )) || {
  echo "Cuadros: 1-12000" >&2;exit 2;
}
frames=$((10#$frames))
profile=$(realpath -e -- "${4:-$root/tools/profile-empty.json}")
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
umask 077
hash=$(sha256sum -- "$rom" | cut -d' ' -f1)
if [[ -n "${GBA2APK_EXPECT_ROM_SHA256:-}" && "$hash" != "$GBA2APK_EXPECT_ROM_SHA256" ]]; then
  echo "SHA-256 distinto: no se ejecutará una versión no identificada" >&2
  exit 2
fi
mkdir -m 700 -- "$out"
printf '%s\n' "$hash" > "$out/input.sha256"
: > "$out/runtime-empty"
node "$root/tools/recompiler.js" "$rom" "${RECOMP_BLOCKS:-9000}" --java-dir "$out/generated" \
  --profile "$profile" --no-cartridge --typed-crt --record-cursors --mono-glyphs \
  --local-arm-dispatch --bios-visual --irq-bootstrap --audit "$out/audit.json" > "$out/translate.log" 2>&1
grep -Eq 'NO_CARTRIDGE[[:space:]]*=[[:space:]]*true' "$out/generated/Program.java"
if command -v "${j}javac" >/dev/null; then
  compiler=("${j}javac" --release 8)
else
  compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8)
fi
"${compiler[@]}" -d "$out/classes" "$out"/generated/*.java \
  "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Headless.java" > "$out/compile.log" 2>&1
if GBA2APK_REQUIRE_DETACHED=1 "${j}java" -cp "$out/classes" com.gba2apk.game.Headless "$out/runtime-empty" \
    --raw "$frames" "$out/last.ppm" > "$out/run.log" 2>&1; then
  if ! grep -Fxq "GBA2APK_DETACHED_COMPLETE frames=$frames" "$out/run.log"; then
    printf '%s\n' 'No se confirmó la ejecución desligada de los cuadros; ver run.log.' > "$out/status.txt"
    exit 1
  fi
  printf '%s\n' 'Completó los cuadros solicitados sin ROM; no acredita jugabilidad.' > "$out/status.txt"
else
  rc=$?
  printf '%s\n' 'Falló antes de completar los cuadros; ver run.log.' > "$out/status.txt"
  exit "$rc"
fi
