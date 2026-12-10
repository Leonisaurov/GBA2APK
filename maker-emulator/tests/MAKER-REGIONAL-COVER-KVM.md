# Maker regional cover gallery (Android 35, offline)

Workflow: `.github/workflows/maker-retail-cover-sdk-lab.yml`. Once the
workflow is registered on the default branch, dispatch manually against the
candidate branch, e.g. `gh workflow run maker-retail-cover-sdk-lab.yml --ref BRANCH`.
It builds the dispatch SHA with the normal x86_64 Maker/APKC scripts and a
one-day lab signer. It never publishes or saves an APK, signing key, ROM or
screenshot as a GitHub asset.

The workflow builds from a private Git archive of the tracked files. In
that copy only, the thumbnail request still checks the production Libretro
URL allowlist but replaces HTTP with lookup of the four exact fixture names
under the Maker's cache. Missing or unexpected requests fail instead of
falling back to the network. Seeded local index and DAT go through normal
Maker parsing and game identification. A disposable root-capable AOSP 35
AVD is required; the lab blocks IPv4 and IPv6 egress by Maker UID before
launch and returns ADB to the ordinary shell for UI interaction.

The fixtures are an authored 512-byte GBA boot loop, one matching DAT row,
four fake box-art paths, and four original flat-color PNGs. Spain-language
availability is deliberately not used as a geographical proxy. The test
checks an initially selectable USA control, switches to Japón with an
injected offline catalog response, and checks that none of the old cards
remain selectable. The real gallery then applies Europa, expects precisely
the two European retail cards (base and
alternate), selects alternate, observes its color in the preview, and
exports via DocumentsUI. The exported APK must verify its signature and
contain the exact authored cart, selected icon pixels, and alternate credit.
The workflow tests gallery selection and APK export, **not HTTP or the
byte-identical signed public APK**. Discard the emulator after running it.

Host (no emulator needed):

    python3 maker-emulator/scripts/smoke-maker-retail-cover-kvm.py --self-test
    bash maker-emulator/scripts/check-host.sh

The host self-test verifies authored image decoding, the APK color/credit
oracle and a wrong-image control. The separate production
`AdditionalCoverCatalogTest` supports a text file of actual Libretro tree
paths as its single optional argument; this exercises official index names
without needing to download their art. The workflow deliberately does not
pull those test images or make a real provider request.
