# Exact production Wi-Fi status handoff (Android API 35)
This lab compiles the tracked Player and shared sources plus a separate instrumentation APK. The workflow enforces the exact parent tree and the production panel hash. No production package, ROM, JNI, TLS, network permission, or release key is used.

The fixture owns real DirectLanWire instances backed by in-process streams. Android's real AlertDialog buttons dispatch through the UI looper. For each of Disconnect and Disable, the fixture:

1. Opens the real status dialog.
2. Retires it either by reopening status on the same cable or by moving the task behind Home and awaiting real pause/resume before adding a replacement cable. The test activity retires the panel in onPause, matching Player's order.
3. Invokes the retained old button and checks that consent, cable identity, and visible dialog stay intact.
4. Invokes the current button, checking distinct outcomes: voluntary leave happens once without revoking consent; Disable revokes consent and closes without claiming voluntary leave.

To compile against SDK 35: set ANDROID_SDK35_DIR to the installed platform and run build-sdk35.sh. In the dedicated CI branch, ci-aosp.sh uses a private SDK, Android/AVD home, and a loopback-only ADB daemon started with an explicit local port, KVM only if already usable, and explicit unprivileged TCG otherwise. AVD runtime and real device transport are separate claims; this does not validate Wi-Fi radios, TLS, or Android Player gameplay.
