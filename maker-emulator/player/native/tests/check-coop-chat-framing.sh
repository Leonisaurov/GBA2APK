#!/usr/bin/env bash
set -euo pipefail
base="$(cd "$(dirname "$0")/.." && pwd)"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
"${JAVAC:-javac}" --release 8 -d "$out" \
  "$base/../src/main/java/com/gitsnup/mgbaandroid/CoopChatFraming.java" "$base/tests/CoopChatFramingTest.java"
"${JAVA_BIN:-java}" -XX:-UsePerfData -cp "$out" com.gitsnup.mgbaandroid.CoopChatFramingTest
