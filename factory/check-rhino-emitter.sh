#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 4 ]] || { echo "Uso: $0 directorio-de-dependencias apksigner.jar entrada.gba máximo-de-bloques" >&2; exit 2; }
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
deps=$(realpath -e -- "$1"); signer=$(realpath -e -- "$2"); rom=$(realpath -e -- "$3")
limit=$4
[[ $limit =~ ^[1-9][0-9]{0,5}$ ]] || { echo "Máximo de bloques inválido" >&2; exit 2; }
for file in "$deps/"{babel.js,rhino.jar,ecj.jar,r8.jar} "$signer" "$rom"; do
    [[ -f "$file" && -r "$file" ]] || { echo "Falta un archivo requerido: $file" >&2; exit 2; }
done
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
d=$(mktemp -d); trap 'rm -rf -- "$d"' EXIT
mkdir "$d/staged" "$d/classes"
bash "$root/factory/stage-compiler.sh" "$d/staged"
node "$root/factory/lower-bundle-syntax.js" "$d/staged" "$deps/babel.js"
(cd "$d/staged"; zip -q "$d/compiler.zip" -- *)
cp="$deps/rhino.jar:$deps/ecj.jar:$deps/r8.jar:$signer"
"${j}javac" --release 8 -cp "$cp" -d "$d/classes" \
    "$root"/factory/src/com/gba2apk/factory/*.java "$root/factory/tests/FactoryCli.java"
env -u GBA2APK_COMPARE_TOOLS -u GBA2APK_COMPARE_PROFILE LANG=C \
    GBA2APK_FACTORY_DETACHED=1 GBA2APK_FACTORY_EMIT_ONLY="$d/rhino" RECOMP_BLOCKS="$limit" \
    "${j}java" -Duser.language=en -Duser.country=US -Xmx850m -cp "$d/classes:$cp" \
    com.gba2apk.factory.FactoryCli "$rom" "$d/compiler.zip"
node "$root/tools/recompiler.js" "$rom" "$limit" --java-dir "$d/node" \
    --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --record-cursors \
    --mono-glyphs --local-arm-dispatch --bios-visual --irq-bootstrap
test -s "$d/rhino/out/Program.java"
diff -qr "$d/node" "$d/rhino/out"
echo 'PASS Node y la fábrica Rhino emitieron los mismos archivos sin cartucho; no se construyó un APK'
