# Exact combined Maker Player: Android API 35 regression
This workflow is limited to maker-hid-link-combined-exact-aosp and has read-only repository permission. It pins both exact parent commit e5807c9 and tree fa0094ae. It adds only test/CI files, not shipped code. There is no release/upload/signing pipeline; local disposable APKs are signed with an ephemeral key for installation, never with product custody or secrets. The private ADB and AVD are removed.

* GamepadApiProbe is byte-identical to green job 48959504615: synthetic A/B and unknown joystick ranges at the real Player Window entry, real modal focus loss and fresh input after refocus. Authored 512-byte cartridge and pinned native Player. Not a physical controller, InputReader, hardware discovery, or nonzero physical joystick result.
* ExactStatusHandoffProbe is byte-identical to green job 48938551292: real Android dialogs/pause/resume using the exact Wi-Fi panel, in-memory wires, and real framework button dispatch. Not radio, socket handshake, Bluetooth, USB or physical cable. Both independent exact guest receipts are mandatory; a missing result, duplicate receipt, or Android failure fails the separate branch.

For source compile only, set ANDROID_SDK35_DIR to the official API35 platform and run the two build-sdk35.sh files without an APK path. The CI workflow is prepared but was not started by the lab author.
