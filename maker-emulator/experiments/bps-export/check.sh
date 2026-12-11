#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
export TMPDIR="$work"
JAVA="${JAVA_BIN:-java}"
JAVAC="${JAVAC_BIN:-javac}"
"$JAVAC" --release 8 -d "$work" ../../maker/src/main/java/app/gbamaker/maker/BpsPatch.java \
  ../../tests/app/gbamaker/maker/BpsPatchTest.java BpsExport.java BpsExportCli.java
"$JAVA" -Xmx8m -cp "$work" app.gbamaker.maker.BpsPatchTest
python3 -B test.py "$JAVA" "$work"
