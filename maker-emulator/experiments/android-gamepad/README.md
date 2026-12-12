# Maker Android gamepad entry-point lab (API 35)
Uses the exact checked-in DirectActivity, host build of the pinned native Player
for x86_64, and the an authored 512-byte loop cartridge.
Not a release. No networking permission, external ROM, host privilege changes,
guest `adb root`, or `setenforce`.

Prerequisites: isolated running API 35 AOSP Android Emulator x86_64 with shell
access to the stock `uinput` tool, SDK35, and pinned `libmain.so` already built
under `PLAYER_LIBRARIES/x86_64/` per the local isolated `ci-aosp.sh`.
Run from repository root:
```sh
export ANDROID_SDK35_DIR="$ANDROID_SDK_ROOT/platforms/android-35"
export ANDROID_SDK35_BUILD_TOOLS="$ANDROID_SDK_ROOT/build-tools/35.0.0"
export PLAYER_LIBRARIES=/absolute/isolated/player-libs
MAKER_GAMEPAD_QA=1 bash maker-emulator/experiments/android-gamepad/build-sdk35.sh /absolute/new-probe.apk
bash maker-emulator/experiments/android-gamepad/run-avd.sh emulator-5590 /absolute/new-probe.apk
```
With no output argument the build script compiles only. The lab APK uses an
independent package and disposable signature; the runner removes only that package.
The self-contained assembler compiles the exact product tree; no chooser test files are required.

| Path exercised | Exact check |
| --- | --- |
| InputReader → InputDispatcher → Player key dispatch | Android identifies separately registered keyboard and controllers. Keyboard X retains intentional key fallback; controller button A/B down and up reach real Player held mask. |
| Linux ABS → Android motion ranges → Player generic motion | Requires X, Y, both hat ranges on InputDevice. Axes center and diagonals, opposing hat/stick cancel, release restores remaining stick and sub-dead-zone stays neutral. |
| Linux detach → real InputManager callback → Player | EOF removes one held device; second device's held bit survives. |
| Visible Player controller discovery | Opens Menú del juego → Mandos y accesorios → Mando físico by touchscreen and visible control bounds; live empty→two→one→empty, keyboard excluded, and the last used device identified without a transport label. |
| Android window focus → Player lifecycle | A real modal steals focus; held state clears, no stale hold on refocus and a fresh controller press works. |

This does not call product dispatch methods by reflection. It observes held
state at the Android-to-native boundary and requires the real core to be open,
but does not claim that the cartridge read those bits or prove haptics or
production remap capture UI. AOSP shell uinput creates guest evdev devices
with Bluetooth/USB bus labels; that does **not** simulate pairing, USB attach,
Bluetooth HID transport, RF reliability, or vendor-specific key maps.
No real emulator execution on the development host. CI alone may produce the runtime receipt MAKER_GAMEPAD_EVDEV_MENU_AOSP_OK. If CI lacks working
`uinput` privileges, wait for the registration timeout and report unsupported;
never synthesize activity callbacks and claim an actual-device pass. A narrower
`adb shell input gamepad keyevent` probe can exercise key dispatch only and must
not satisfy the full receipt (it creates neither matching InputDevice ranges
nor InputDeviceListener removals).

References: [AOSP uinput register, inject, EOF](https://android.googlesource.com/platform/frameworks/base/+/82b08385c0041701acffb86b55bf6b19b5ffc531/cmds/uinput/README.md),
[CTS UinputDevice shell pattern](https://android.googlesource.com/platform/cts/+/46cfc81401d85b6fbe8f8569eacaa16eb20f8f4a/libs/input/src/com/android/cts/input/UinputDevice.java).

Run 48948685305 reached the native Player, sent and released a real guest USB-labelled keyboard key, then timed out on the first combined Bluetooth-bus + EV_ABS fixture. It did not identify a parser, kernel or Android framework failure because streams were discarded. The follow-up uses the [Android 15 uinput parser](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/android15-release/cmds/uinput/src/com/android/commands/uinput/JsonStyleParser.java) symbolic control aliases and waits for the [stock sync reply](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/android15-release/cmds/uinput/src/com/android/commands/uinput/Device.java) independently of InputManager enumeration. On a full-pad failure it also tries Bluetooth keys-only, USB keys+axes and USB keys-only under the same shell identity. Inventory, stdout/stderr and targeted EventHub logs distinguish the resulting seams; no diagnostic result substitutes for the full pass.

Run 48950180316 separated guest creation from application visibility. For the keyboard, the guest sent sync and EventHub/InputReader logged the exact name (InputReader ID 15), yet the app inventory still ended at ID 14 when the fixture timed out. The next probe times separately from submission to stock uinput sync and from sync to exact application-visible Android ID/name/vendor/product. An independent application InputManager listener on its own Handler reports delivery versus the original Player's UI thread. Shell EventHub logs do not satisfy the API-entry or visible-menu checks. If the exact app still misses the device, report Android publication unproven in this environment; do not replace it with nominal input.

Run 48953596419 reached Android-visible GAMEPAD and JOYSTICK (ID 16) and confirmed all four motion ranges, but failed before holding GBA A. The Android 15 [Generic.kl](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/android15-release/data/keyboards/Generic.kl) defines 304 as BUTTON_A and 305 as BUTTON_B, and the fixture writes EV_KEY then SYN_REPORT. This revision verifies the exact device advertises BUTTON_A/B and the actual Player has focus before emission. It starts a new input command time base and waits for a stock acknowledgement just after the first key batch. A passive Window callback proxy calls the real callback and records scan/action/source, focus and the held mask before and after dispatch. That distinguishes command processing, application receipt and state changes without supplying a replacement event. The real Android path and final full criteria are unchanged.
