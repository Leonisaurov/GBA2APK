#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
mkdir "$d/staged" "$d/fixtures" "$d/emitted"
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
bash "$root/factory/stage-compiler.sh" "$d/staged"
node "$root/tools/tests/local-thumb-dispatch-fixture.js" "$d/fixtures"
node "$root/tools/tests/bios-visual-fixture.js" "$d/fixtures"
node "$root/tools/tests/irq-bootstrap-fixture.js" "$d/fixtures"
node "$root/tools/tests/cpuset-bank-audit.js" "$d/fixtures"
node "$root/factory/tests/shim-parity.js" "$d/staged" "$d/fixtures" "$d/emitted"
"${j}javac" --release 8 -d "$d/classes" "$root/factory/src/com/gba2apk/factory/CompilerFiles.java" \
  "$root/factory/tests/CompilerFilesTest.java"
"${j}java" -cp "$d/classes" com.gba2apk.factory.CompilerFilesTest "$d/staged" "$d/emitted/shim" "$d/accepted"
