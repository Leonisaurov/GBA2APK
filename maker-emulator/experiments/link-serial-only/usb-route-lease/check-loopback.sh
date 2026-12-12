#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
out="$(mktemp -d)"
trap 'rm -rf -- "$out"' EXIT
if command -v javac >/dev/null; then j=(javac); else j=(java -m jdk.compiler/com.sun.tools.javac.Main); fi
"${j[@]}" -d "$out" UsbRouteLease.java UsbBoundConnect.java UsbBoundLoopbackTest.java
timeout 15 java -cp "$out" com.gitsnup.mgbaandroid.UsbBoundLoopbackTest
