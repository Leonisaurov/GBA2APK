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

## Exact-edition catalog messages (offline, candidate Maker)

Use a fresh, root-capable **AOSP API 28** AVD, not a Play Store image. Run
from `maker-emulator/`. The helper verifies the supplied Maker hash and
version using Build Tools 35.0.0 and uses its exact embedded Player template:

    python3 scripts/smoke-player-cheat-catalog-kvm.py --self-test
    "$ANDROID_SDK_ROOT/emulator/emulator" -avd disposable-api28 -accel on -no-snapshot -port 5558
    # Once booted, use the actual candidate values (version code is an integer):
    python3 scripts/smoke-player-cheat-catalog-kvm.py --disposable-avd \
      --serial emulator-5558 --maker /absolute/path/to/candidate.apk \
      --maker-version VERSION --maker-code VERSION_CODE --sha256 CANDIDATE_SHA256

Four different generated test packages carry only locally authored 512-byte
cartridges. The production Libretro cache writes records from a synthetic
transport: recognized edition with one valid and one incompatible row, wrong
CRC (no exact match), recognized edition without a catalog, and recognized
edition whose entire catalog has an unsupported format. A device-local root
step seeds only those test packages' cache and rejects both IPv4 and IPv6
egress for their UIDs; discard the AVD after testing. No provider is contacted,
no cheat is activated, and no real game data or production key is used.

The Android path uses the actual Player toolbar, Buscar, Libretro, and the
consent dialog. It checks readable owned nodes within the 720×400 landscape
viewport, that a recognized compatible row and the unsupported count coexist,
and that negative states don't offer saving. `--self-test` only checks synthetic
cache generation/readback and message selection in the JVM; it does not
certify the layout, talkback output, or actual network providers.

In GitHub Actions, manually dispatch **Maker exact-edition cheat catalog
(manual, offline guest)** on the branch whose code you want tested. Use
`gh workflow run maker-cheat-catalog-sdk-lab.yml --ref BRANCH` after the
workflow is registered on the default branch. It checks out the dispatch SHA,
builds x86_64 with the pinned build inputs, signs with a one-day throwaway key
and extracts the exact embedded Player. No existing release, publishing
environment, or signing secrets are needed. Nothing is uploaded; only test
status and the candidate SHA appear in the job log. An APK built here is not
an update for the installed stable Maker.
