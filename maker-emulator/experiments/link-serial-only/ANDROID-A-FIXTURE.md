# One Android SDK AVD + desktop native peer (test build only)

Use the authored CC0 fixtures and an isolated diagnostic Player build. This
does not enable the public feature, contain a commercial game, or claim
compatibility with physical Android Wi-Fi, Bluetooth, USB or all games.
The desktop uses the same Java owner, JNI/mGBA Direct bridge and TLS event
implementation. Only the Android side runs an APK.

## Desktop gate

Use the pinned Maker mGBA source, a compatible Linux host PIC static build
(CMAKE_POSITION_INDEPENDENT_CODE=ON), host JNI headers, and the NDK LLVM bin.

~~~sh
export MGBA_SOURCE=/absolute/pinned/maker/mgba
export MGBA_PIC=/absolute/host-mgba-pic
export JNI_HEADERS=/absolute/jdk/include
export GBA_LLVM=/absolute/ndk/toolchains/llvm/prebuilt/linux-x86_64/bin
bash check-android-a-counterpart.sh
~~~

This runs both peers as separate JVM/native processes over authenticated
TCP loopback. It checks that an A held from before boot cannot begin Link,
one new A does not start the other player, the second A gate is independent,
and each completes eight transactions across two generations with separate
battery SRAM. It also checks that both A screens and the green result were
rendered. This desktop gate does not run Android.

## One SDK AVD

~~~sh
WORK=/tmp/maker-link-single-avd-lab
bash android-a-counterpart.sh prepare "$WORK"
bash android-a-counterpart.sh listen-sdk "$WORK"
~~~

WORK must be a fresh absolute directory. The desktop process listens only
on loopback with a short-lived local PKCS#12 test identity. Its invitation
is stored in **$WORK/host/invite.txt** (0600); don't post it in chat, CI logs,
or captured screenshots. The invitation's address alone is rewritten to
**10.0.2.2**, the SDK AVD's alias for desktop loopback; certificate pin and
single-use token stay unchanged. Do not use this alias outside the AVD.
The desktop waits 90 seconds for a client. Once a matching invitation is
presented, there are 20 seconds to authorize it with
**touch "$WORK/host/approve"**. Stop the process to cancel before a peer
arrives. The launcher removes the lab key and invitation on exit/timeout.

1. Enable Link in a **disposable diagnostic variant only**, not for a release.
   Generate a unique game APK using only **link-a-role1.gba** from WORK and
   a throwaway signing key. Record the source SHA, APK digest, ABI, Android
   API, and feature flag. Role 0 runs on Linux; it isn't needed in that APK.
2. Keep the generated game foreground. Wait for the blue screen with large
   white **A**, without pressing it. Confirm the SDK AVD has a selected local
   IPv4 Wi-Fi/Ethernet network; SDK virtual Wi-Fi is fine. Open the Player
   Link panel, choose **Pegar invitación**, paste the private invite locally,
   and select **Unirme**. Approve on the desktop. Expect **PAIRED_FOREGROUND
   role=0** and **WAIT_A_1** on the desktop. “Canal listo” is not evidence
   of a game exchange.
3. Give Android a fresh A tap (on-screen A or Android keyevent 96 for
   gamepad A with focus on the game), then **touch "$WORK/host/press-a-1"**.
   The fixture is cyan during transfer. A stable amber screen on Android
   plus **WAIT_A_2** on desktop is evidence of the first four transfers and
   re-entry into the guest GPIO menu. No reconnect or restart.
4. With the same TLS connection, tap Android A a second time and
   **touch "$WORK/host/press-a-2"**. Expect green on Android and
   **PASS FIXTURE ... boots=1 presses=2 cable=8 modes=2** on desktop.
   **$WORK/host/verified** exists only after the desktop verifies both
   rounds, four baud rates, pixel states, and its separate local SRAM.
   Take screenshots of blue, amber and green without any invitation visible.
5. Red is a fixture failure. Record the precise failed milestone: LAN
   selection/route, approval, cable readiness, first round, re-entry or
   result rendering. If the AVD cannot route to the alias, report transport
   as unverified rather than substituting a fake channel. To disconnect an
   active desktop peer, use **touch "$WORK/host/cancel"**. Hardware, Android
   versions beyond the AVD tested, Bluetooth, USB and commercial games all
   remain separate acceptance gates.

## Install the isolated fixture directly

If the disposable Android device has already proved Maker's generation path,
skip reinstalling Maker and generating the game on every network attempt.
Prepare the x86_64 Player template with the lab-only menu gate enabled, the
two LAN permissions, and a version name ending in `-lab`. Then:

~~~sh
bash build-sdk-player-fixture.sh /absolute/qa-player-template.apk /new/private/output
adb install --no-streaming /new/private/output/link-role1-qa.apk
adb shell am start -n "$(cat /new/private/output/component.txt)"
~~~

The builder compiles the authored role fixture from source, uses an ephemeral
test key, verifies its certificate, verifies exact ROM bytes and 16 KiB native
alignment, and excludes the key and standalone ROM from the output directory.
It rejects a production template. Never offer this game APK as a Maker release.

Use a temporary directory with sufficient disk space for the AVD overlays.
A full RAM-backed temporary filesystem can stall boot or truncate Android
screenshots before any Link communication occurs. Prefer a KVM-enabled runner
when available, and use the same namespace for the AVD and desktop peer.
