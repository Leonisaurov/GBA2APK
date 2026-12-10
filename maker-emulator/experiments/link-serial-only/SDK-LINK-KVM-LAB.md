# Opt-in KVM gate for Android Link

No release, user save, ROM, signing key, or APK is uploaded. This does not
switch on the production Link menu. The workflow is manual-only and has
read-only repository access. It uses one fresh KVM-accelerated API 28 x86_64
SDK emulator and one desktop mGBA/JNI peer. The only game bytes are the
authored CC0 A-gated fixture built from this tree. The generated game and
ephemeral keys are deleted with the disposable runner workspace.

## Portable runner without the workflow

Install the JDK 21 and SDK packages used by the manual workflow. In a KVM
environment with no other SDK emulator already connected, run:

~~~sh
export JAVA_HOME=/absolute/jdk21
export ANDROID_SDK_ROOT=/absolute/android-sdk
export MAKER_LINK_KVM_QA=1
qa="$(mktemp -d)"
trap 'rm -rf -- "$qa"' EXIT
bash prepare-sdk-link-kvm.sh "$qa/materials"
bash run-sdk-link-kvm.sh "$qa/materials/player" "$qa/materials/peer"
~~~

Prepare archives the tracked HEAD into a temporary copy, enables the LAN
feature only inside it, and marks the QA template with a -lab version. It
uses the standard pinned mGBA/APKC source builds, generates a throwaway
certificate and compiles both fixture roles. The runner can also accept
separately prepared private fixture/desktop directories from the existing
fixture scripts. It checks the APK's -lab marker, exact generated role-1
contents and package ID before installing. If KVM is missing, or another
AVD is already connected, it aborts rather than falling back to software
emulation or using an active device.

## Read the exact stage result

- **avd_boot**: Android completed a bounded KVM boot.
- **route_preflight**: the Android shell connected to an independent
  desktop loopback socket through 10.0.2.2 and received its nonsecret
  marker. This does not prove the app's selected Wi-Fi/Ethernet
  NetworkSocketFactory routes to that alias.
- **fixture_blue**: Android drew the author-built fixture. Screenshots
  are pulled from an Android file, parsed and checked as PNGs, not streamed
  through adb exec-out.
- **invite_input**, **invite_submit**: local Android EditText matched the
  actual ephemeral token byte-for-byte before tapping Unirme, and then its
  form closed. The harness deletes UI XML on both ends, and no token is
  printed to a command log or supplied in the local adb process arguments.
- **app_pairing**: the desktop authenticated the actual Android app by
  the pinned TLS invitation. This is distinct from both the shell probe
  and the Android UI toast.
- **round_one**, **ANDROID LINK**: Android and the stock desktop Direct
  client both played the first round and re-entered without reset. The
  second round counts only after the Android green result and exact
  desktop confirmation.

A previous Android attempt reached the blue fixture and opened the form;
the server timed out *before accepting TCP*, and the old harness hadn't
confirmed the exact typed invitation. These are separate gates now.
The host-only contract tests (without starting an AVD) are run with
**python3 -B check-sdk-link-lab.py**. A headless Linux loopback test and a
green AVD result, even when both pass, do not establish two physical
Android phones, Bluetooth, direct USB, or commercial game compatibility.


## Optional two-Android direct virtual Wi-Fi topology

Run the manual workflow with `topology=two-android-wifi` or set both
`MAKER_LINK_KVM_QA=1` and `MAKER_LINK_DUAL_QA=1`, run
`prepare-sdk-link-kvm.sh /private/materials`, and then
`run-sdk-link-dual-kvm.sh /private/materials`. Use an empty disposable KVM
runner and Android Emulator 36.5+; see
[Android's shared Wi-Fi and legacy isolation documentation](https://developer.android.com/studio/run/emulator-networking-interconnect).

The dual topology boots both AVDs with API 35. The successful single-AVD
Android↔desktop control intentionally still uses API 28. The initial dual
API 28 attempt booted both AVDs but never obtained a usable WLAN IPv4 on
role 0. For API 35, the lab separately checks Wi-Fi enabled, actual
association to the emulator's AndroidWifi AP, and WLAN IPv4 assignment;
it requests association once if it didn't happen automatically.
The gate requires distinct `wlan0`
addresses and the Android host's unchanged invitation for its real WLAN
IP: no loopback alias as destination, port forwarding, native desktop peer,
or relay. It uses both exact authored fixture APKs, confirms the host ACCEPT
and guest's Android TCP/TLS logs, and requires simultaneous blue→amber→green
acceptance from the two game instances with two separate A gestures.
Token content, key, ROM, APK, screenshots and raw logcat are not uploaded.
If shared WLAN provisioning fails, the run stops; it must not be marked a
transport success. Even a green result establishes only Android emulated
Wi-Fi, not physical devices, Bluetooth, USB, or a commercial ROM.
