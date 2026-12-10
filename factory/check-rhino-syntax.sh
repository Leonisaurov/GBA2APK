#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 2 ]] || { echo "Uso: $0 babel.js rhino.jar" >&2; exit 2; }
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
babel=$(realpath -e -- "$1");rhino=$(realpath -e -- "$2")
d=$(mktemp -d);trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
mkdir "$d/staged" "$d/classes"
bash "$root/factory/stage-compiler.sh" "$d/staged"
node "$root/factory/lower-bundle-syntax.js" "$d/staged" "$babel"
"${j}javac" --release 8 -cp "$rhino" -d "$d/classes" "$root/factory/tests/RhinoSyntaxTest.java"
"${j}java" -cp "$d/classes:$rhino" com.gba2apk.factory.RhinoSyntaxTest "$d/staged"
