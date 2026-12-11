#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
owner=../../../player/src/main/java/com/gitsnup/mgbaandroid
sources=("$owner"/Direct{CableAttempt,LinkOwner,LinkNative}.java
         SafeRecoveryWindow.java PlayerRecoveryIngress.java PlayerRecoveryIngressTest.java)
if command -v "${j}javac" >/dev/null; then
  "${j}javac" --release 8 -d "$temp" "${sources[@]}"
else
  "${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$temp" "${sources[@]}"
fi
"${j}java" -ea -cp "$temp" com.gitsnup.mgbaandroid.PlayerRecoveryIngressTest
