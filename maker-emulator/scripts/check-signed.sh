#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="${SMOKE_DIR:-$PWD/build/signed-smoke}"
BT="${ANDROID_SDK_ROOT:?}/build-tools/35.0.0"
TEMPLATE="${PLAYER_TEMPLATE:-${BUILD_DIR:-$PWD/build/manual}/player-unsigned.apk}"
JAVA="${JAVA_BIN:-java}"
mkdir -p "$OUT/classes"
"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$BT/lib/apksigner.jar" -d "$OUT/classes" \
  maker/src/main/java/app/gbamaker/maker/{TemplateApk,PrivateBattleImport,PrivateBattleBps,PackageId}.java tests/app/gbamaker/maker/MakeFixture.java
"$JAVA" -cp "$OUT/classes:$BT/lib/apksigner.jar" app.gbamaker.maker.MakeFixture "$TEMPLATE" "$OUT" "${MAKER_KEYSTORE:?}" > "$OUT/results"
while read -r apk id; do
  "$BT/zipalign" -c -P 16 4 "$apk"
  "$JAVA" -jar "$BT/lib/apksigner.jar" verify --verbose "$apk" | grep -Fx 'Verified using v2 scheme (APK Signature Scheme v2): true'
  "$BT/aapt2" dump badging "$apk" > "$OUT/badging.txt"
  grep -F "package: name='$id'" "$OUT/badging.txt"
  grep -F "launchable-activity: name='com.gitsnup.mgbaandroid.DirectActivity'" "$OUT/badging.txt"
done < "$OUT/results"
