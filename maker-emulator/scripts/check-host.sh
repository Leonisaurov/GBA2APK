#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
JAVA="${JAVA_BIN:-java}"
"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$OUT" \
  maker/src/main/java/app/gbamaker/maker/{TemplateApk,PackageId,HistoryCoverStore,CoverCatalogPolicy}.java \
  tests/app/gbamaker/maker/{TemplateApkTest,HistoryCoverStoreTest,CoverCatalogPolicyTest}.java tests/app/gbamaker/player/*.java
for test in maker.TemplateApkTest maker.HistoryCoverStoreTest maker.CoverCatalogPolicyTest player.InputRouterTest player.SaveFilesTest; do
  "$JAVA" -cp "$OUT" "app.gbamaker.$test"
done
