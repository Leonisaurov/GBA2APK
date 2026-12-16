#!/usr/bin/env bash
# Test-only fixture, using the same disposable signer as the candidate job.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "${GITHUB_ACTIONS:-}" = true && "${GITHUB_REPOSITORY:-}" = Leonisaurov/GBA2APK &&
   "${GITHUB_REF:-}" = refs/heads/maker-hid-link-combined && $# = 1 ]]
: "${RUNNER_TEMP:?}" "${ANDROID_SDK_ROOT:?}" "${APKC_BIN:?}" "${MAKER_KEYSTORE:?}" "${MAKER_KEY_PASS:?}" "${MAKER_KEY_ALIAS:?}"
[[ "$MAKER_KEY_ALIAS" = disposable-maker-candidate ]]
tmp=$(mktemp -d "$RUNNER_TEMP/maker-saf-build.XXXXXXXX")
trap 'rm -rf -- "$tmp"' EXIT
out=$(realpath -m -- "$1")
[[ "$out" == "$(realpath -e "$RUNNER_TEMP")/"* && ! -e "$out" ]]
source_dir="$PWD/scripts/fixtures/maker-saf"
export APKC_JOBS="${APKC_JOBS:-2}"
mkdir -p "$tmp/src/app/gbamaker/qa/fixture" "$tmp/res/values"
cp "$source_dir/AndroidManifest.xml" "$tmp/"
cp "$source_dir/MakerFixtureProvider.java" "$tmp/src/app/gbamaker/qa/fixture/"
printf '%s\n' '<resources><string name="fixture_desc">Disposable SAF fixture</string></resources>' > "$tmp/res/values/strings.xml"
(
  cd "$tmp"
  "$APKC_BIN" build --signer jvm --keystore "$MAKER_KEYSTORE" --storepass "$MAKER_KEY_PASS" --keyalias "$MAKER_KEY_ALIAS"
)
bt="$ANDROID_SDK_ROOT/build-tools/35.0.0"
"$bt/zipalign" -c -P 16 4 "$tmp/build/app.apk"
"$bt/apksigner" verify --print-certs "$tmp/build/app.apk" > "$tmp/certificates"
cert="$(keytool -exportcert -keystore "$MAKER_KEYSTORE" -alias "$MAKER_KEY_ALIAS" -storepass:env MAKER_KEY_PASS | sha256sum | cut -d' ' -f1)"
[[ "$cert" =~ ^[0-9a-f]{64}$ && "$cert" != 001af7901ae175352ee125888c7d1d2019d3940ef8dc1aa30d89b35d8d209287 ]]
grep -Fxq "Signer #1 certificate SHA-256 digest: $cert" "$tmp/certificates"
"$bt/aapt2" dump badging "$tmp/build/app.apk" > "$tmp/badging"
grep -Fq "package: name='app.gbamaker.qa.fixture'" "$tmp/badging"
# The protection on the exported provider is a caller permission, not a requested one.
! grep -q "^uses-permission" "$tmp/badging"
cp --no-clobber "$tmp/build/app.apk" "$out"
test -s "$out"
