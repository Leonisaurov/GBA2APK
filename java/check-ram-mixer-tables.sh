#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/ram-mixer-tables.js" "$d"
"${j}javac" --release 8 -d "$d" "$d/MixerRateFixture.java"
"${j}java" -cp "$d" MixerRateFixture
