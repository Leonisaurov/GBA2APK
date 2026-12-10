#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
JAVA="${JAVA_BIN:-java}"
"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$OUT" \
  player/src/main/java/com/gitsnup/mgbaandroid/SecondaryMenuLayout.java \
  player/native/tests/SecondaryMenuLayoutTest.java
"$JAVA" -cp "$OUT" com.gitsnup.mgbaandroid.SecondaryMenuLayoutTest
