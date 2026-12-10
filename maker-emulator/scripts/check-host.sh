#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
JAVA="${JAVA_BIN:-java}"
"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$OUT" \
  maker/src/main/java/app/gbamaker/maker/{TemplateApk,PackageId,HistoryCoverStore,HistoryViewport,CoverCatalogPolicy,CoverIdentity,CoverSearchPlan,CoverGalleryPlan,CartridgePhotoCatalog,RetailCoverCatalog}.java \
  tests/app/gbamaker/maker/{TemplateApkTest,HistoryCoverStoreTest,HistoryViewportTest,CoverCatalogPolicyTest,CoverIdentityTest,CoverSearchPlanTest,CoverGalleryPlanTest,AdditionalCoverCatalogTest}.java tests/app/gbamaker/player/*.java
for test in maker.TemplateApkTest maker.HistoryCoverStoreTest maker.HistoryViewportTest maker.CoverCatalogPolicyTest maker.CoverIdentityTest maker.CoverSearchPlanTest maker.CoverGalleryPlanTest maker.AdditionalCoverCatalogTest player.InputRouterTest player.SaveFilesTest; do
  "$JAVA" -cp "$OUT" "app.gbamaker.$test"
done

P=player/src/main/java/com/gitsnup/mgbaandroid
"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$OUT" \
  "$P"/{InputState,GamepadProfile,FramePacer,PadLayout,PadSettings,RumblePulse,MotionSample,SpeedPcm,SlotPreviewStore,CheatCatalog,OnlineCheatCatalog,LibretroCheatCatalog,CheatInput,CheatIndex,CheatBatch,ToolbarGeometry,PlayerMenuLayout,BatteryBackup}.java \
  player/native/tests/{InputTest,GamepadProfileTest,RumblePulseTest,MotionSampleTest,SlotPreviewStoreTest,ToolbarGeometryTest,PlayerMenuLayoutTest}.java \
  tests/touch-layout/PadLayoutTest.java tests/app/com/gitsnup/mgbaandroid/{FramePacerTest,SpeedPcmTest,CheatCatalogTest,OnlineCheatCatalogTest,LibretroCheatCatalogTest,CheatIndexTest,CheatBatchTest,BatteryBackupTest}.java
"$JAVA" -cp "$OUT" InputTest
for test in GamepadProfileTest FramePacerTest PadLayoutTest RumblePulseTest MotionSampleTest SpeedPcmTest SlotPreviewStoreTest CheatCatalogTest OnlineCheatCatalogTest LibretroCheatCatalogTest CheatIndexTest CheatBatchTest ToolbarGeometryTest PlayerMenuLayoutTest BatteryBackupTest; do
  "$JAVA" -cp "$OUT" "com.gitsnup.mgbaandroid.$test"
done
cc -std=c11 -Wall -Wextra -Werror -O2 player/native/tests/emerald_candy_test.c -o "$OUT/emerald-candy"
"$OUT/emerald-candy"

bash player/native/tests/check-direct-lan.sh
