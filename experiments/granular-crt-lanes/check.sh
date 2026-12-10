#!/usr/bin/env bash
set -euo pipefail
src=$(cd -- "$(dirname -- "$0")" && pwd)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
j=${JAVA:-java}
node "$src/holdout.js" "$tmp/Initializers.java"
"$j" -Xmx96m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main -d "$tmp" "$tmp/Initializers.java" "$src/Probe.java"
"$j" -Xmx64m -XX:ActiveProcessorCount=1 -cp "$tmp" Probe
