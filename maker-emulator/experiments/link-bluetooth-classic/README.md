# Bluetooth Classic transport preflight (experimental, no Maker change)

The lab component is a standalone, disposable APK for **two fresh Android 35
x86_64 AVDs on one KVM host**. It has no Internet permission, ROM, mGBA, JNI,
Maker code, TLS, or file-transfer feature. An authenticated Android RFCOMM
socket carries only three small challenge/response records. Passing here
is transport evidence, not a physical-radio, Maker integration, Link game,
BLE, throughput, or background reliability result.

Primary references:
[Emulator netsim and Bluetooth Classic](https://developer.android.com/studio/run/emulator-networking-advanced),
[AOSP netsim CLI](https://android.googlesource.com/platform/tools/netsim/+/4d43feac40a4006c9187e630df72b1cc45c22955/rust/netsim-cli/netsim-cli.md),
[AOSP virtual radio peers](https://android.googlesource.com/platform/external/python/bumble/+/HEAD/docs/mkdocs/src/platforms/android.md),
[Android nearby-device permissions](https://developer.android.com/develop/connectivity/bluetooth/bt-permissions),
[Android RFCOMM connect/accept](https://developer.android.com/develop/connectivity/bluetooth/connect-bluetooth-devices).
Android 31+ uses runtime `BLUETOOTH_CONNECT`, `BLUETOOTH_SCAN` (not used
for location) and `BLUETOOTH_ADVERTISE`; stock permission and pairing
prompts are not suppressed. No private MACs, keys or packet captures go
in the test report. The code logs only constant stage names.

## Host validation (no Android run)

With a JDK, SDK platform 35 and Build Tools 35.0.0 already installed:

    cd maker-emulator/experiments/link-bluetooth-classic
    bash build.sh --self-test
    lab="$(mktemp -d)"
    bash build.sh "$lab/apk"

The host test exercises identical guest/host record code over pipes and
rejects a wrong prefix, wrong echo, and wrong acknowledgment. The build
uses an ephemeral key and asserts there is no Internet permission.

## Android transport validation (required separately)

Use a disposable Linux KVM host and an official Emulator with netsim CLI
(prefer 36.5 or newer for the documented tooling). Do not use any
personal AVD, attach a real Bluetooth dongle or connect real phones. Use
two separately created fresh AOSP system image profiles, e.g.
`system-images;android-35;default;x86_64`. If that image reports
`NO_CLASSIC_ADAPTER`, record the image and use an official 35
`google_apis` image as a separately identified control, not an automatic
substitution. Create the profiles with the same SDK and place both hosts
inside the same private emulator/daemon scope (same Linux user and
`ANDROID_TMP`). Use distinct AVD names and even emulator ports; no
snapshots, no companion apps, no external network needed:

    export ANDROID_USER_HOME="$lab/android" ANDROID_AVD_HOME="$lab/android/avd" ANDROID_TMP="$lab/tmp"
    mkdir -p "$ANDROID_AVD_HOME" "$ANDROID_TMP"
    avdmanager="$ANDROID_SDK_ROOT/cmdline-tools/latest/bin/avdmanager"
    emulator="$ANDROID_SDK_ROOT/emulator/emulator"
    adb="$ANDROID_SDK_ROOT/platform-tools/adb"
    test -r /dev/kvm && test -w /dev/kvm
    for name in classic-host classic-guest; do
      printf 'no\n' | "$avdmanager" create avd --name "$name" \
        --package 'system-images;android-35;default;x86_64' --device pixel_2
    done
    "$emulator" -avd classic-host -port 5558 -accel on -no-snapshot -noaudio >"$lab/host.log" 2>&1 &
    "$emulator" -avd classic-guest -port 5560 -accel on -no-snapshot -noaudio >"$lab/guest.log" 2>&1 &
    "$emulator" -version

In that same environment, run the SDK's bundled `netsim version` and
`netsim devices` (check the installed Emulator package for the CLI path).
**Do not proceed to diagnose discovery** until one invocation of the CLI
lists both expected AVDs in the same scene. If two AVDs cannot share a
daemon in this Emulator build, report the setup as unsupported/unverified.
The Android UI's Bluetooth feature or adapter alone does not prove it.
Use `-netsim-args="--logtostderr"` for disposable daemon startup
diagnostics if needed; do not record packets by default.

After both boot and are unlocked, restrict actions to their exact serials:

    for serial in emulator-5558 emulator-5560; do
      test "$("$adb" -s "$serial" shell getprop ro.kernel.qemu | tr -d '\r')" = 1 || exit 1
      test "$("$adb" -s "$serial" shell getprop sys.boot_completed | tr -d '\r')" = 1 || exit 1
      "$adb" -s "$serial" shell svc wifi disable
      "$adb" -s "$serial" shell svc data disable
      "$adb" -s "$serial" install --no-streaming "$lab/apk/ClassicLab.apk"
      "$adb" -s "$serial" shell am start -W -n app.gbamaker.bluetoothlab/.ClassicProbe
    done

In each exact guest UI, first try the Bluetooth button without granting
permission; it must report `PERMISSIONS_REQUIRED` and change the label of
that same button to request Nearby Devices. Tap the relabeled button, then
approve Nearby Devices
in the OS dialog and enable via the standard system prompt. Set *host*
discoverable via its button and approve the system's timed prompt. On the
*guest*, start Classic discovery and wait for `DISCOVERY_ONE_PEER`.
Before bonding, the RFCOMM connect action must report `BOND_REQUIRED`.
Then tap Pair, approve the matching OS prompts on both AVDs, and wait for
`BOND_CONFIRMED` on the guest. Now open the host RFCOMM server, wait for
`RFCOMM_LISTENING`, then connect on the guest. Report success only if both
`RFCOMM_OK_HOST` and `RFCOMM_OK_GUEST` are observed. Stop the lab and discard
both AVDs after testing since their bonds and device name are lab-only.

Read only lines tagged by the lab:

    "$adb" -s emulator-5558 logcat -d -s MakerClassicLab:I
    "$adb" -s emulator-5560 logcat -d -s MakerClassicLab:I

Interpretation:
- No shared scene or missing Classic capability: emulator topology/image
  problem; no result about Android app RFCOMM.
- Shared scene and adapters on but no peer: discoverability/inquiry layer,
  not an RFCOMM or TLS failure. Verify the timed host consent before retry.
  If supported by the installed netsim CLI, choose the host's exact device
  name from `netsim devices`, switch **Classic** down and confirm no peer,
  then up and try again before the visibility window expires.
- One peer but no `BOND_CONFIRMED`: pairing/confirmation layer, not socket I/O.
- Bond succeeded, host listening, connect/setup or exchange failed:
  restrict diagnosis to secure SDP/RFCOMM or byte exchange as indicated by
  last stage marker. Do not introduce an insecure fallback just to go green.
- Both success markers with Wi-Fi/data disabled: Classic transmit/receive
  proven for those two virtual peers, not any hardware or game.

Use the local Android run or one operator-driven remote KVM run; this
repository change deliberately does not register or dispatch a workflow.

## Manual CI: topology and adapters by default

Use **Maker Bluetooth Classic topology (manual, no artifacts)**, or
`gh workflow run maker-bluetooth-classic-preflight.yml --ref BRANCH` once the
workflow is registered on the default branch. It creates two disposable
official AOSP 35 AVDs, requires a single verbose netsim snapshot that
identifies both exact devices and their Classic radios, and independently
checks the Android feature and probe's adapter from each guest. It needs
no APK, permission grants or secrets from a user and destroys the temporary
AVDs, APK and signer. Unknown netsim formats or missing AVD/Classic evidence
fail as inconclusive, not as an assertion that Bluetooth cannot work.

A default green run **does not** cover discovery, OS pairing or RFCOMM.
An explicit `permission_pair: true` dispatch adds scoped interactions with
stock permission, detectability and pairing prompts on the two disposable
API 35 guests. It checks denial before permission, actual Classic inquiry,
empty bonds before pairing, and exact positive readback on **both** sides
via `BluetoothAdapter.getBondedDevices` and `BOND_BONDED`. It never opens
RFCOMM. Unknown UI formats fail the tier as inconclusive; do not use
blind-coordinate taps, silent permission grants or hidden pairing APIs to
work around them.


The SDK may include `netsimd` but omit `netsim`. In that case the
workflow obtains the Linux x86_64 client from the
[pinned official AOSP emulator prebuilt commit](https://android.googlesource.com/platform/prebuilts/android-emulator-build/common/+/9a1433b8f1217e4f50f0c8c423dbbc3b167fd230/netsim/linux-x86_64/),
checks SHA-256, and retains the daemon that came with the SDK. If the
installed SDK declares `NetsimCliUi`, the run requests it only on its
temporary AVD launches. The client must query that daemon successfully;
no cross-version compatibility is presumed. Readable adapters are reported
independently, but that is not a substitute for a same-daemon inventory.

If the Nearby prompt is not found, read the fixed `nearby_trace` markers:
no click means input was not delivered to the probe handler; a click and
dispatch without callback distinguishes a pending framework request from a
completed empty/partial/denied callback. Focus loss is corroboration only,
not evidence of consent. No marker replaces the validated stock Allow tap
and the app's immediate checks of all three permissions.

For the Nearby request button specifically, the API 35 lab keeps its
scrollable form inside real system-bar/cutout insets. The harness requires
one fully contained app-owned button at the same physical target in two
fresh UI reads. It applies a normal touch and requires app-side DOWN, UP,
and click evidence before waiting on Android's stock permission dialog.

If the unique Nearby target receives no first pointer event, the lab permits
one 120 ms stationary touchscreen press on that same re-attested control.
It refuses to retry after any observed button touch/cancel, click, dispatch
or result. The app can distinguish a DOWN that reached its window inside
or outside the button; no raw event geometry is published.

The second request now uses the same Android Button/view and physical row
as the first proven negative touch. The first touch only checks access and
relabels the button. The second touch alone dispatches the Nearby request;
Stock Allow still owns the effective grant.

Run 48643683075 confirmed shared-scene and both adapters, then a valid
host permission-required check. Both attempt commands ran; the final trace
contained activity-level DOWN inside the target geometry, but no button
DOWN, click, or framework dispatch. The trace was deduplicated and does not
identify which individual injection reached the activity. This is not an
OS permission denial, a pairing failure or a verified fix. The first tap's
trace is now reported separately, and the request lookup requires the same
computed point as the first, known-good negative touch.

### Optional tier 3: secure Classic RFCOMM

Run [48646870617](https://github.com/Leonisaurov/GBA2APK/actions/runs/48646870617)
verified both stock permission/enable paths, host discoverability, inquiry,
both named pairing prompts, and bilateral bond readback. It did not connect
a socket. On a disposable workflow run, set `secure_rfcomm: true` to repeat
tiers 1/2 and then open the secure RFCOMM listener on the host. The command
waits for the listener before allowing the guest to connect, checks the
exact expected single bonded peer at both socket boundaries, and requires
both nonce transcript success markers. Wi-Fi and cellular data remain off.
No insecure fallback, payload logging or additional Android permission is
introduced. This is still the standalone diagnostic; it does not validate
physical radios, Bluetooth gamepads, Maker integration or GBA Link.
