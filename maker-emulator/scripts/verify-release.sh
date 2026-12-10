#!/usr/bin/env bash
set -euo pipefail
apk="${1:?Maker APK path required}"
bt="${ANDROID_SDK_ROOT:?}/build-tools/35.0.0"
expected="${MAKER_CERT:?Existing Maker certificate SHA256 required}"
[[ "$expected" =~ ^[A-Fa-f0-9]{64}$ ]]
signature="$("$bt/apksigner" verify --verbose --print-certs "$apk")"
grep -Fxq 'Verified using v2 scheme (APK Signature Scheme v2): true' <<< "$signature"
mapfile -t fingerprints < <(printf '%s\n' "$signature" | sed -nE 's/^Signer #[0-9]+ certificate SHA-256 digest: ([A-Fa-f0-9]{64})$/\1/p')
[[ ${#fingerprints[@]} = 1 && "${fingerprints[0],,}" = "${expected,,}" ]] ||
  { echo 'Maker signing certificate mismatch; refusing release.' >&2; exit 1; }
"$bt/zipalign" -c 4 "$apk"
badging="$("$bt/aapt2" dump badging "$apk")"
grep -F "package: name='app.gbamaker.maker' " <<< "$badging"
grep -F "versionName='${GITHUB_REF_NAME#maker-v}'" <<< "$badging"
python3 - "$apk" <<'PY'
import io, sys, zipfile
forbidden = ('.gba', '.agb', '.gb', '.gbc', '.sav', '.srm', '.ss0', '.bios',
             '.p12', '.pfx', '.jks', '.keystore', '.pem', '.key', '.pk8')
def check(apk):
    for entry in apk.infolist():
        if entry.filename.lower().endswith(forbidden):
            raise SystemExit(f'Forbidden file in release APK: {entry.filename}')
with zipfile.ZipFile(sys.argv[1]) as outer:
    check(outer)
    entries = [i for i in outer.infolist() if i.filename == 'assets/player.apk']
    assert len(entries) == 1, 'Expected exactly one player template'
    with zipfile.ZipFile(io.BytesIO(outer.read(entries[0]))) as player:
        check(player)
        assert {'lib/arm64-v8a/libmain.so', 'lib/x86_64/libmain.so'} <= set(player.namelist()), 'Both Player ABIs required'
PY
