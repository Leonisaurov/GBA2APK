#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
src="$here/../../player/src/main/java/com/gitsnup/mgbaandroid"
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
javac -d "$tmp" "$src/InputState.java" "$src/PadSettings.java" "$src/PadLayout.java" "$here/PadLayoutTest.java"
java -cp "$tmp" com.gitsnup.mgbaandroid.PadLayoutTest
