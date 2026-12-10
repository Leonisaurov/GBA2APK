# Opt-in synthetic Factory UI conversion on the existing Android CI AVD

Do not run against a user device. The script accepts only emulator-5554
with the exact adb-emulator name gba2apk-smoke and refuses an installed
Factory/child or an existing /sdcard/Download/Juego-GBA.apk. It uses
public UI/accessibility and ADB only; no production UI/API is changed.

To pilot on an otherwise fresh hosted Android API 34 AVD, use instead of
(both) current launch-factory-art.sh and android-emulator-smoke.sh:

    python3 experiments/factory-ui-synthetic/drive.py "$SMOKE_WORK" "$BUILD_TOOLS_DIR"

The standard build step still supplies factory.apk and fixture-id; its
host-built child is not used by this script. The script rebuilds the tiny
repository synthetic input, compares it byte-for-byte to assets/demo.gba
before Android interaction, and explicitly verifies the APKC/SDK Factory
package and APK signature. It selects only the built-in synthetic-demo
button, verifies its source label, automatic profile and checked without-ROM
box, and waits for the expected package com.gba2apk.install.g<digest>.
It uses the visible Android document picker to export to Downloads under
the original filename. It refuses unexpected popups/providers/inputs or
unique-selector failures instead of approving a confirmation or overwriting
an existing file. No anonymous Unknown Apps permission is granted.

The exported child is pulled to the ephemeral runner only. Its manifest
package, APK signature and existing detached synthetic payload contract
must all pass before the original child AVD smoke installs it with ADB,
opens its launcher, and verifies render, touch movement and reset. ADB
install is pre-authorized solely for the named ephemeral CI AVD. No package
installer dialogs, permission prompts, signing keys, APKs or ROMs are
forwarded/uploaded. The host scratch directory deletes the artifact and
synthetic ROM. The AVD is discarded by the caller; there is no cleanup on
any other device.

Verified here: actual APKC/Go 1.26.11 build with the pinned source,
APK manifest/signature, 9 exact Factory strings in its real DEX,
and assets/demo.gba identity f657fab9af694be9. Run
python3 experiments/factory-ui-synthetic/check.py for the mocked whole
control flow and 13 refusals. The mock asserts the host-built child cannot
substitute for the exported artifact and that a malformed child is not
passed to ADB install. Local KVM/AVD was unavailable; actual Android 14
DocumentsUI accessibility, AndroidKeyStore/private-key signing,
compiler/preflight on ART, built-child launch and inputs are unverified for
this new flow. CI 47056077461 already exercised Factory boot and the
host-built child in ART, not this in-app conversion. No workflow, remote,
or default behavior is changed by this source-only pilot.

Package/source notes: Android DocumentsUI's SaveFragment historically uses
android:id/button1 and the navigation drawer's Show roots description.
These are bounded selectors, not fallbacks to random dialog detection:
if the API 34 AVD shows a different accessibility hierarchy, capture the
exact failed selector and adjust in CI rather than tapping blindly.

The safest first invocation is a manual one-run workflow_dispatch boolean
with default false. When enabled, use the command above only after the
usual build, on the same clean named AVD, replacing the two smoke commands
rather than running after them. Pass the explicit SDK location
$ANDROID_HOME/build-tools/35.0.0 if BUILD_TOOLS_DIR was not exported from the
build step. Keep the current SDK/APKC smoke as default until the pilot
succeeds. The host runner guards allow 180 seconds for compilation status,
35 for completed export and 150 for the established child smoke, in addition
to ADB launch/picker commands and emulator startup. Set a separate bounded
emulator-step allowance for the manual pilot; these are not measured ART
timings.
