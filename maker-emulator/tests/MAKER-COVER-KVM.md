# Maker 0.1.12 cover chooser smoke

Run from `maker-emulator` on a Linux host with writable `/dev/kvm`, Android SDK
Build Tools (aapt2/apksigner on PATH), Python 3 and a **fresh disposable** Android
AVD booted with `-accel on`. No Google account or ROM collection is needed.
A portrait AVD of roughly 400×720 dp is sufficient. This probe takes the exact
already-downloaded, signed release APK, never rebuilds/resigns it or opens a
remote catalog. Use the SHA-256 from the release's published checksum.
The script disables Wi-Fi and mobile data on this test guest and installs one
app into the guest. Dispose of the AVD to revert its state.

    python3 scripts/smoke-maker-cover-kvm.py --self-test
    python3 scripts/smoke-maker-cover-kvm.py --fixture-only /tmp/authored-bpes.gba
    ANDROID_HOME=/path/to/sdk
    "$ANDROID_HOME/emulator/emulator" -accel-check
    "$ANDROID_HOME/emulator/emulator" -avd disposable-api28 -accel on -no-snapshot -port 5558
    # In another shell; wait for Android to finish booting first.
    python3 scripts/smoke-maker-cover-kvm.py \
      --serial emulator-5558 --disposable-avd --apk /path/to/GBA2APK-Maker.apk \
      --sha256 SHA256_FROM_RELEASE

The temporary 512-byte cartridge uses a synthetic BPE-family header for the
Spanish edition and an authored ARM self-loop. There is no copy of a game,
Nintendo logo, BIOS, save data, or gameplay claim. The SHA-256 of the fixture
is `b053e8eb56eeb959cacfe7d76e3bcb1dc443d948a7f9bc1d0fa4356265de32b0`.

Pass lines distinguish:

1. The route picker actually shows Libretro, GB Hardware Database, LaunchBox,
   Wikimedia, local import and original offline entries; visibility alone does
   not prove any remote service accepts the query or returns valid images.
2. A controlled offline option is opened and confirmed, then a saved APK has
   a 192×192 PNG and the exact original-design attribution.
3. Force-stop Maker, reopen, edit the same history instance and generate again;
   the author-confirmed PNG hash and credit persist. Reset to pixel icon creates
   a different PNG without the original-design credit as a negative control.

Remote transport, retail license confirmation and exact real cartridge parity
are explicitly out of scope. The local `--self-test` exercises only the fixture
and archive oracles; it is not an Android UI result.
