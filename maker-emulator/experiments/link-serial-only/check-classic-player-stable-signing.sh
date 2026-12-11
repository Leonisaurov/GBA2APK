#!/usr/bin/env bash
# Proven update identity on signed -lab output; never accept a production key.
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_SDK_ROOT:?}"
umask 077
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
export MAKER_LINK_STABLE_QA_KEY="$scratch/classic-repeatable-QA.p12"
# A single disposable QA certificate is stable across independent builds in this test.
export MAKER_LINK_STABLE_QA_PASSWORD
MAKER_LINK_STABLE_QA_PASSWORD="$(python3 -c 'import secrets;print(secrets.token_urlsafe(24))')"
"${KEYTOOL:-keytool}" -genkeypair -keyalg RSA -keysize 2048 -alias fixture -dname CN=ClassicBluetoothCandidateQA \
    -validity 3 -storetype PKCS12 -keystore "$MAKER_LINK_STABLE_QA_KEY" -storepass:env MAKER_LINK_STABLE_QA_PASSWORD >/dev/null 2>&1
unset MAKER_BT_GENERATED_CI
for v in 201 202; do
    MAKER_BT_LAB_REVISION="$v" bash build-classic-player-candidate.sh "$scratch/v$v" >"$scratch/v$v.log" 2>&1 ||
      { tail -30 "$scratch/v$v.log" >&2;exit 1; }
done
bt="$ANDROID_SDK_ROOT/build-tools/35.0.0"
roles=(0 1)
if [[ "${MAKER_BT_SOLO_UPGRADE_FIXTURE:-0}" == 1 ]]; then roles=(0); fi
for role in "${roles[@]}"; do
    for version in 201 202; do
        apk="$scratch/v$version/role$role/link-role$role-qa.apk"
        "$bt/apksigner" verify --print-certs "$apk" |
            sed -n 's/^Signer #1 certificate SHA-256 digest: //p' >"$scratch/role$role-v$version.cert"
        grep -E '^[a-f0-9]{64}$' "$scratch/role$role-v$version.cert" >/dev/null
        "$bt/aapt2" dump badging "$apk" >"$scratch/v$version-$role.badging"
        grep -Eq "versionCode='$version'.*versionName='[0-9.]+-lab'" "$scratch/v$version-$role.badging"
        manifest="$("$bt/aapt2" dump xmltree --file AndroidManifest.xml "$apk")"
        grep -Fq 'app.gbamaker.LAB_CLASSIC_LINK' <<<"$manifest"
        ! grep -Eq 'LAB_CLASSIC_FIXTURE|android:debuggable.*=true' <<<"$manifest"
    done
    cmp "$scratch/role$role-v201.cert" "$scratch/role$role-v202.cert"
    cmp "$scratch/v201/role$role/component.txt" "$scratch/v202/role$role/component.txt"
done
if [[ "${#roles[@]}" == 2 ]]; then cmp "$scratch/role0-v202.cert" "$scratch/role1-v202.cert"; fi
echo 'PASS normal GUI APK: version advances and package/certificate are stable, no test handoff or debug flag'
