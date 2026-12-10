#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
JAVA="${JAVA_BIN:-java}"
"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$OUT" \
  maker/src/main/java/app/gbamaker/maker/{TemplateApk,PackageId,HistoryCoverStore}.java \
  tests/app/gbamaker/maker/{TemplateApkTest,HistoryCoverStoreTest}.java tests/app/gbamaker/player/*.java
for test in maker.TemplateApkTest maker.HistoryCoverStoreTest player.InputRouterTest player.SaveFilesTest; do
  "$JAVA" -cp "$OUT" "app.gbamaker.$test"
done
