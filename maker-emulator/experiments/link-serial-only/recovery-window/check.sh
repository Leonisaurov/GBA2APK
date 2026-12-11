#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
temp="$(mktemp -d)";trap 'rm -rf "$temp"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then
    "${j}javac" --release 8 -d "$temp" SafeRecoveryWindow{,Test}.java
else
    "${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$temp" SafeRecoveryWindow{,Test}.java
fi
"${j}java" -cp "$temp" com.gitsnup.mgbaandroid.SafeRecoveryWindowTest
