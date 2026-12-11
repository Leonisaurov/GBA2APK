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
version="$(sed -nE "s/^package: name='app.gbamaker.maker' versionCode='([0-9]+)'.*/\1/p" <<< "$badging")"
[[ "$version" =~ ^[1-9][0-9]*$ ]]
template="$(mktemp -d)"
trap 'rm -rf -- "$template"' EXIT
python3 - "$apk" "$template/player.apk" <<'PY'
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
    payload = outer.read(entries[0])
    with zipfile.ZipFile(io.BytesIO(payload)) as player:
        check(player)
        assert {'lib/arm64-v8a/libmain.so', 'lib/x86_64/libmain.so'} <= set(player.namelist()), 'Both Player ABIs required'
    with open(sys.argv[2], 'wb') as out:
        out.write(payload)
PY
python3 "$(dirname "$0")/verify-classic-production.py" --apk "$bt/aapt2" "$apk" "$template/player.apk"
player_badging="$("$bt/aapt2" dump badging "$template/player.apk")"
grep -Fq "package: name='app.gbamaker.game.g0000000000000000' versionCode='$version' versionName='${GITHUB_REF_NAME#maker-v}' " <<< "$player_badging"
player_signature="$("$bt/apksigner" verify --verbose --print-certs "$template/player.apk")"
grep -Fxq 'Verified using v2 scheme (APK Signature Scheme v2): true' <<< "$player_signature"
mapfile -t player_fingerprints < <(printf '%s\n' "$player_signature" | sed -nE 's/^Signer #[0-9]+ certificate SHA-256 digest: ([A-Fa-f0-9]{64})$/\1/p')
[[ ${#player_fingerprints[@]} = 1 && "${player_fingerprints[0],,}" = "${expected,,}" ]]
echo 'PASS embedded Player package, version, signing continuity and ABIs'
script_dir="$(cd "$(dirname "$0")" && pwd)"
python3 "$script_dir/verify-public-coop-apk.py" "$apk" \
  --coop-class 'Lcom/gitsnup/mgbaandroid/DirectCoopConsent;' --cert-sha256 "$expected" \
  --aapt2 "$bt/aapt2" --apksigner "$bt/apksigner"
