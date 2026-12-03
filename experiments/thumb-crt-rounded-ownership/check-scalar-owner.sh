#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
mkdir "$d/"{0,64}
node "$here/check-scalar-owner.js" "$d"
for n in 0 64;do
    source="$d/$n/NativeGnuCrtWords.java"
    if grep -Eiq 'f12ad4f0|0d1bf47e' "$source";then exit 1;fi
    "${j}javac" --release 8 -d "$d/app$n" "$source" "$here/ScalarWordProbe.java"
    "${j}java" -cp "$d/app$n" com.gba2apk.game.ScalarWordProbe "$((n==0?67:91))"
done
echo 'PASS generated JVM scalar helper returns one initializer and rejects other lanes'
