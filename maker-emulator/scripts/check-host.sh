#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
JAVA="${JAVA_BIN:-java}"
printf '%s  %s\n' 9caac977a0af0c2229abd397eee3345899c4020da2a1a0b711c1cc543fe3719d \
  maker/src/main/assets/launchbox/bootstrap-5.3.9.min.css | sha256sum --check
test -s maker/src/main/assets/launchbox/BOOTSTRAP-LICENSE.txt
"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$OUT" \
  maker/src/main/java/app/gbamaker/maker/{TemplateApk,PackageId,HistoryCoverStore,HistoryViewport,CoverCatalogPolicy,CoverIdentity,CoverSearchPlan,CoverGalleryPlan,CoverComparison,RetailCoverCatalog,CatalogRomEdition,CoverProvider,OpenversePolicy,LaunchBoxArtPolicy}.java \
  tests/app/gbamaker/maker/{TemplateApkTest,HistoryCoverStoreTest,HistoryViewportTest,CoverCatalogPolicyTest,CoverIdentityTest,CoverSearchPlanTest,CoverGalleryPlanTest,CoverComparisonTest,AdditionalCoverCatalogTest,CatalogRomEditionTest,OpenversePolicyTest,LaunchBoxArtPolicyTest}.java tests/app/gbamaker/player/*.java
for test in maker.TemplateApkTest maker.HistoryCoverStoreTest maker.HistoryViewportTest maker.CoverCatalogPolicyTest maker.CoverIdentityTest maker.CoverSearchPlanTest maker.CoverGalleryPlanTest maker.CoverComparisonTest maker.AdditionalCoverCatalogTest maker.CatalogRomEditionTest maker.OpenversePolicyTest maker.LaunchBoxArtPolicyTest player.InputRouterTest player.SaveFilesTest; do
  "$JAVA" -cp "$OUT" "app.gbamaker.$test"
done

P=player/src/main/java/com/gitsnup/mgbaandroid
"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$OUT" \
  "$P"/{InputState,GamepadProfile,FramePacer,PadLayout,PadSettings,PadRegistry,RumblePulse,MotionSample,SpeedPcm,SlotPreviewStore,CheatCatalog,LibretroCheatCatalog,LibretroCatalogCache,CheatProviders,CheatDiagnostics,CheatInput,CheatIndex,CheatBatch,CheatSelectionSession,StoredCheats,CheatSheetLayout,ToolbarGeometry,PlayerMenuLayout,BatteryBackup}.java \
  player/native/tests/{InputTest,GamepadProfileTest,RumblePulseTest,MotionSampleTest,SlotPreviewStoreTest,ToolbarGeometryTest,PlayerMenuLayoutTest}.java \
  tests/touch-layout/PadLayoutTest.java tests/app/com/gitsnup/mgbaandroid/{MisterEwramSubset,FramePacerTest,SpeedPcmTest,CheatCatalogTest,LibretroCheatCatalogTest,LibretroCatalogCacheTest,CheatProvidersTest,CheatIndexTest,CheatBatchTest,CheatSelectionSessionTest,StoredCheatsTest,CheatSheetLayoutTest,BatteryBackupTest}.java
"$JAVA" -cp "$OUT" InputTest
for test in GamepadProfileTest FramePacerTest PadLayoutTest RumblePulseTest MotionSampleTest SpeedPcmTest SlotPreviewStoreTest CheatCatalogTest LibretroCheatCatalogTest LibretroCatalogCacheTest CheatProvidersTest CheatIndexTest CheatBatchTest CheatSelectionSessionTest StoredCheatsTest CheatSheetLayoutTest ToolbarGeometryTest PlayerMenuLayoutTest BatteryBackupTest; do
  "$JAVA" -cp "$OUT" "com.gitsnup.mgbaandroid.$test"
done
bash player/native/tests/check-direct-lan.sh

bash player/native/tests/check-secondary-menu.sh

"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$OUT" -d "$OUT" \
  "$P/LiveCheatSlots.java" tests/app/com/gitsnup/mgbaandroid/LiveCheatSlotsTest.java
"$JAVA" -cp "$OUT" com.gitsnup.mgbaandroid.LiveCheatSlotsTest


"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$OUT" \
  "$P/StartupResume.java" tests/app/com/gitsnup/mgbaandroid/StartupResumeTest.java
"$JAVA" -cp "$OUT" com.gitsnup.mgbaandroid.StartupResumeTest

bash tests/check-coop-profile.sh
bash player/native/tests/check-coop-chat-framing.sh
bash tests/chat-owner/check.sh
python3 scripts/check-public-coop-apk.py
"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$OUT" \
  "$P"/{DirectCableAttempt,ClassicInvitationRetention,ClassicPermissionFence,ClassicInvitationDeadline}.java \
  tests/app/com/gitsnup/mgbaandroid/ClassicTransportIsolationTest.java
"$JAVA" -cp "$OUT" com.gitsnup.mgbaandroid.ClassicTransportIsolationTest
"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$OUT" -d "$OUT" "$P/PadRegistry.java" tests/app/com/gitsnup/mgbaandroid/PadRegistryTest.java
"$JAVA" -cp "$OUT" com.gitsnup.mgbaandroid.PadRegistryTest
"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$OUT" -d "$OUT" \
  tests/app/com/gitsnup/mgbaandroid/GamepadMotionBatchTest.java
"$JAVA" -cp "$OUT" com.gitsnup.mgbaandroid.GamepadMotionBatchTest
"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$OUT" -d "$OUT" \
  "$P/GamepadCapture.java" tests/app/com/gitsnup/mgbaandroid/GamepadCaptureTest.java
"$JAVA" -cp "$OUT" com.gitsnup.mgbaandroid.GamepadCaptureTest
"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$OUT" -d "$OUT" \
  "$P"/{DirectLinkNative,DirectLinkOwner}.java tests/app/com/gitsnup/mgbaandroid/DirectLinkAdmissionOwnershipTest.java
"$JAVA" -cp "$OUT" com.gitsnup.mgbaandroid.DirectLinkAdmissionOwnershipTest
"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$OUT" -d "$OUT" \
  tests/app/com/gitsnup/mgbaandroid/ClassicInvitationPromptTest.java
"$JAVA" -cp "$OUT" com.gitsnup.mgbaandroid.ClassicInvitationPromptTest
"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$OUT" -d "$OUT" \
  tests/app/com/gitsnup/mgbaandroid/ClassicVisibleDepartureTest.java
"$JAVA" -cp "$OUT" com.gitsnup.mgbaandroid.ClassicVisibleDepartureTest

"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$OUT" -d "$OUT" \
  tests/app/com/gitsnup/mgbaandroid/GamepadHeldGestureTest.java
"$JAVA" -cp "$OUT" com.gitsnup.mgbaandroid.GamepadHeldGestureTest
