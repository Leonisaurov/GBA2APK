# Generated Player Cheats UI gate (API 28, landscape)

Use a fresh disposable x86_64 Android 9 AVD with Linux KVM and Android SDK
Build Tools 35.0.0. Java 11+ plus keytool are required for the temporary
lab signer. Keep commercial games, personal data, and production signing
keys out of the guest. This is not a physical device or network test.

    python3 scripts/smoke-player-cheats-kvm.py --self-test
    python3 scripts/smoke-player-cheats-kvm.py --fixture-dir /tmp/cheats-qa
    "$ANDROID_SDK_ROOT/emulator/emulator" -avd disposable-api28 -accel on -no-snapshot -port 5558
    # After boot:
    python3 scripts/smoke-player-cheats-kvm.py --disposable-avd --serial emulator-5558 \
      --maker /path/to/exact/signed/Maker-0.1.15.apk \
      --sha256 SHA256_PUBLISHED_FOR_THAT_APK

The script verifies the exact supplied Maker hash, package, version and
signature. It reads its embedded Player into a temporary directory, then
materializes and signs **only a disposable synthetic player** using the
same archive builder. The signed Maker APK and Player template files are
not overwritten. The authored 512-byte cartridge contains a reset branch
and ARM self-loop; no BIOS or commercial ROM is included. The temporary
`.cht` has 24 named 16-bit CodeBreaker writes to separate positions in
WRAM and no codes marked on. The fixture is not a game or a commercial
cheat catalog.

UI checks: open landscape Player's toolbar and initial cheat hub (no vacant
groups); import the authored catalog using Android SAF; verify results are
visible without expanding format filters; scroll the actual result widget
to select both ends, return to the first result and confirm selection was
retained; save both with cheats off; force-stop and reopen Player, then
verify the saved groups are still present and off. No cheat is activated.
The lab turns off guest network access before opening Player and makes no
external catalog requests. Dispose of the AVD to revert test settings.

`--self-test` covers fixture checksum and catalog bounds; it does not run
Android. A packaging result alone does not certify the UI or persistence.
