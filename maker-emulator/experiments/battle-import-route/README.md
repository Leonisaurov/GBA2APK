# Opt-in 2v2 import gate (no runtime, no release)

Maker recognizes the purpose from the BPS metadata bytes, not its filename.
The existing Android file picker and history remain the only route: pick the
base ROM and BPS, then use the regular name/icon/export flow. Plain BPS or UPS
and GCPR use the pre-existing paths; no matching GBT2 is ever downgraded into
ABI7 to get around a rejection. An unavailable build says “Esta versión de
Maker no admite parches de combate 2v2”; a failing signed import says that
the patch does not match the ROM or its signature is not valid. Missing or
wrong template assets deny export without using the normal Player.

A lab build would need two privately provisioned compiled app assets:
`battle-import-lab/v1.policy` (GBABLA1, two independent fixed P-256 SPKIs,
then SHA-256 of the exact dedicated template) and
`battle-import-lab/player.apk`. Neither is in this branch. These are
trusted build inputs, never alternate files the user picks and never
supplied via patch metadata. Public release custody explicitly rejects
these assets and the private runtime capability. The default release is
intentionally incapable of accepting GBT2.

The source branch integrates the Java Maker Android lifecycle only. It
does not port the native battle runtime, any cartridge-specific layout,
signer, key, fingerprint, cart or patch. A prepared product template still
requires a separately audited native gate, Android verifier/loader and
controlled release provisioning. Before enabling it, exercise the actual
picker → prepared output → generated Player → native handshake and match
in Android with approved inputs. Keep the output off the public feed until
that passes. Host tests generate invented bytes and two ephemeral signers;
the ZIP fixture is not an installable Player.

## Disposable Android 35 integration control

This control runs the **actual Maker APK** and a tiny, no-native-code
Player replacement. It reuses the already authored GBA-header fixture
from the public co-op SAF lab, does not read commercial inputs, and generates
two one-use P-256 capability authorities on the runner. No fixture binaries,
profiles or keys are tracked. In a **fresh disposable API 35 AOSP AVD**:

```bash
w=$(mktemp -d)
trap 'rm -rf -- "$w"' EXIT
bash build.sh "$w"                       # JAVA_HOME / ANDROID_HOME with SDK 35
python3 smoke.py --disposable-avd --serial emulator-5558 \
  --sdk "$ANDROID_HOME" --staging "$w"
```

The helper does not create, boot or erase an AVD. Supply a dedicated local
AVD with no personal data or existing Maker/generated package installed.
Do not use a physical device with this helper. It disconnects the
disposable AVD from Wi-Fi/mobile data. A separate no-permission
instrumentation APK publishes exactly the three build-generated inputs as
the owner of their official MediaStore Downloads rows. It uses
`IS_PENDING`, checks independent provider size/SHA-256 readback before
the real DocumentsUI selector and rechecks all three after the test.
No app, patch or cart is written into Downloads by shell. No runtime
data is uploaded.

Checks intended on-device:

1. Choose the authored cart and individually a damaged/valid one-file
   patch in the real picker. The CRC-valid damaged signature must show the
   2v2 refusal. The valid patch reaches Maker's customize/export flow.
2. Export and verify v2 signature and exact generated synthetic cart and
   capability. The signer must differ from the host bootstrap Maker key:
   Maker's production export method signs this path with AndroidKeyStore.
3. Enable install app-op on the disposable AVD only, tap Maker's
   **Instalar** and tap the Android-owned confirmation. This tests Maker's
   provider handoff and installation, not the Unknown Sources settings
   UX. Start the generated APK and read the verifier's acceptance label.
4. Replace only the copied verifier APK's capability signature byte,
   locally re-sign the enclosing negative APK, and install it separately
   on the disposable AVD to prove the Player's refusal independent of
   the APK signature. No cartridge instructions or gameplay are executed.

The build also runs the generated BPS against real Maker JVM classes and
checks acceptance plus refusal of CRC-valid damaged metadata. Running
`python3 smoke.py --self-test` uses no adb and checks the MediaStore
size/hash witness parsing and scoped mutation helper. The Android driver remains unexecuted until a permitted
AVD is available. The verifier APK deliberately has no emulator/JNI or
browser/transport feature; a passing job would not establish native 2v2,
Link, Android support of the real candidate or actual gameplay. No CI
workflow was launched or published.

### Optional hosted disposable run

The existing manual workflow **Maker public co-op import (manual, offline
authored fixtures)** keeps its default-branch input contract, with no inputs.
On the exact `lab-maker-032-battle-import` branch the manual run selects only
`battle-capability-ui`. The existing GCPR job stays on its two previous
candidate branches. The new job provisions official SDK build tools and a
stock AOSP image, generates its own fixtures locally, then tests on one clean
AVD. No uploaded artifact, cache or signing material, real-input URL, or
development machine connection is accepted. After separate authorization to
push and dispatch that exact branch, choose it in the GitHub workflow menu
or run:

```bash
gh workflow run maker-coop-public-sdk-lab.yml \
  --repo Leonisaurov/GBA2APK --ref lab-maker-032-battle-import
```

Do not choose main for this new check. Hosted AVD execution is pending.

### Launch markers after provider installation

An installed package path is not evidence that the installer relinquished
the foreground. The driver checks that Maker resumed, verifies that Package
Manager resolves the exact installed verifier component, and classifies the
`am start -W` result instead of assuming a shell success means the activity
opened. Offline AAPT2 badging verifies that the renamed generated manifest
preserves the intended fixture launcher.

The verifier paints an initial screen before background checking. The
disposable lab logs only per-launch nonce-bound CREATE, FOCUS and
VERIFY_ACCEPT / VERIFY_REJECT states. A decision marker alone is not a UI
pass: the verifier also needs window focus and a fresh package-owned,
visible accessibility label for the expected decision. The failure summary
separates these outcomes without printing raw system logs, keys, profiles or
cart bytes. No claim of runtime denial follows from a missing accessibility
label by itself.

### Local stock JNI startup checkpoint

The default lab above remains a Java verifier with no shipped JNI. For an
additional experimental, local test, point the fixture recipe at a copy
of the **public** Maker 0.1.32 release APK. It will use only its stock
x86_64 `libmain.so` after checking the exact release checksum and exported
JNI descriptors. It does not obtain, copy or provision a battle-enabled
native library or any cartridge-dependent layout. No network is needed
once the public APK is available.

```bash
bash native-startup/check-host.sh /path/to/public/GBA2APK-Maker.apk
w=$(mktemp -d)
trap 'rm -rf -- "$w"' EXIT
BATTLE_NATIVE_MAKER_APK=/path/to/public/GBA2APK-Maker.apk bash build.sh "$w"
python3 smoke.py --disposable-avd --serial emulator-5558 --sdk "$ANDROID_HOME" \
  --staging "$w" --native-stock-maker /path/to/public/GBA2APK-Maker.apk
```

The host check compiles the exact three JNI declarations using javac,
confirms their exported names and architecture in the pinned release,
then tests that Maker's real materializer keeps the native bytes unchanged
and embeds the correct authored capability. It does not execute mGBA.
The Android variant uses the same signed, invented input fixtures.
Only after Java verifies the capability against the measured bytes staged
in app-private space does the fixture load stock JNI and try native
open, two successive frame counters and close. The corrupted-capability
control must never call System.loadLibrary. The visible acceptance/
rejection marker is still required in addition to the native witnesses.
This is a stock core startup smoke, not native authorization, Link,
hardware validation, or a genuine battle. There is no CI hook or
publication for the optional native variant.
