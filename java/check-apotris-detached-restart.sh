#!/usr/bin/env bash
# Freshly translate the official external holdout, without a runtime cartridge.
set -Eeuo pipefail
umask 077
r=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
variant=--restart
case ${1-} in
    --placement) variant=; shift ;;
    --hold|--battery|--stats-frontier) variant=$1; shift ;;
esac
[[ $# == 2 ]] || { echo "usage: $0 [--placement|--hold|--battery|--stats-frontier] official-Apotris-v4.2.0.gba pinned-mgba-libretro.so" >&2; exit 2; }
rom=$(realpath -e -- "$1")
stock=$(realpath -e -- "$2")
[[ $(wc -c <"$rom") == 4194304 ]]
printf '%s  %s\n' 4691845d1b45608f162479b5e7d1eed56088dc7720d2591d74b274d5c103f83b "$rom" | sha256sum -c -
d=$(mktemp -d); trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
cp -- "$rom" "$d/input.gba"
# Use one general worklist budget; no title profile, seed list or trace input.
node "$r/tools/recompiler.js" "$d/input.gba" 24000 --profile "$r/tools/profile-empty.json" \
    --typed-crt --irq-bootstrap --no-cartridge --audit "$d/audit.json" --java-dir "$d/gen"
rm -- "$d/input.gba"
if command -v "${j}javac" >/dev/null; then
    jc=("${j}javac" --release 8)
else
    jc=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8)
fi
"${jc[@]}" -d "$d/classes" "$d"/gen/*.java "$r"/java/src/com/gba2apk/game/*.java "$r/java/tests/Headless.java"
# Include only JVM bytecode at runtime; any newly emitted resource requires
# separate review instead of adding the generated directory to the classpath.
[[ -z $(find "$d/gen" -type f ! -name '*.java' -print -quit) ]]
rm -r -- "$d/gen"
bash "$r/java/check-apotris-gameplay.sh" ${variant:+"$variant"} "$rom" "$stock" "$d/classes" "$d/result"
