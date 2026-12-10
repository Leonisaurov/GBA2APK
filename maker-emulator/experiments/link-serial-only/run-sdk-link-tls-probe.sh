#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
[[ ${MAKER_LINK_TLS_PROVIDER_QA:-} == 1 && $# == 1 ]] || exit 64
: "${ANDROID_SDK_ROOT:?}"
export ANDROID_SDK_ROOT="$(realpath "$ANDROID_SDK_ROOT")" ANDROID_HOME="$(realpath "$ANDROID_SDK_ROOT")"
apk="$(realpath "$1")"
[[ -f "$apk" ]] || exit 64
[[ -c /dev/kvm && -r /dev/kvm && -w /dev/kvm ]] || {
    echo 'KVM absent: provider probe not run'; exit 78; }
emu="$ANDROID_SDK_ROOT/emulator/emulator"
adb="$ANDROID_SDK_ROOT/platform-tools/adb"
manager="$(realpath "$ANDROID_SDK_ROOT/cmdline-tools/latest/bin/avdmanager")"
[[ "$manager" == "$ANDROID_SDK_ROOT/cmdline-tools/"*/bin/avdmanager ]] || exit 78
image='system-images;android-35;google_apis;x86_64'
[[ -s "$ANDROID_SDK_ROOT/system-images/android-35/google_apis/x86_64/system.img" ]] || exit 78
aapt="$ANDROID_SDK_ROOT/build-tools/35.0.0/aapt2"
umask 077
tmp="$(mktemp -d "${RUNNER_TEMP:-/tmp}/maker-link-provider.XXXXXXXX")"
pid=
serial=emulator-5584
cleanup(){
    if [[ -n "$pid" ]]; then
        timeout 5 "$adb" -s "$serial" emu kill >/dev/null 2>&1 || kill "$pid" 2>/dev/null || true
        wait "$pid" 2>/dev/null || true
    fi
    rm -rf -- "$tmp"
}
trap cleanup EXIT
unset ANDROID_SDK_HOME
export ANDROID_USER_HOME="$tmp/android-user" ANDROID_EMULATOR_HOME="$tmp/android-user" ANDROID_AVD_HOME="$tmp/avd"
mkdir "$ANDROID_USER_HOME" "$ANDROID_AVD_HOME"
"$aapt" dump badging "$apk" >"$tmp/badging"
grep -Eq "^package: name='app[.]gbamaker[.]linklabtls'.* versionName='1[.]0-lab-only'" "$tmp/badging" || exit 64
"$adb" start-server >/dev/null
if "$adb" devices | awk '$1 ~ /^emulator-/{found=1} END{exit(!found)}'; then
    echo 'Existing emulator found; provider probe did not touch it'; exit 78
fi
name="maker-link-provider-$BASHPID"
if ! printf 'no\n' | "$manager" create avd -n "$name" -k "$image" >"$tmp/create" 2>&1; then
    echo 'FAIL provider_avd_create'; exit 78
fi
"$emu" -avd "$name" -port 5584 -accel on -no-window -no-snapshot -no-boot-anim -noaudio -no-metrics \
    -gpu swiftshader_indirect -memory 1536 -cores 2 -feature -Vulkan >"$tmp/emulator" 2>&1 &
pid=$!
deadline=$((SECONDS+150))
until [[ "$(timeout 4 "$adb" -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" == 1 ]]; do
    if ((SECONDS>=deadline)) || ! kill -0 "$pid" 2>/dev/null; then echo 'FAIL provider_avd_boot'; exit 78; fi
    sleep 2
done
[[ "$(timeout 5 "$adb" -s "$serial" shell getprop ro.kernel.qemu | tr -d '\r')" == 1 &&
   "$(timeout 5 "$adb" -s "$serial" shell getprop ro.build.version.sdk | tr -d '\r')" == 35 ]] || exit 78
timeout 45 "$adb" -s "$serial" install -t --no-streaming "$apk" >/dev/null 2>&1
run=0
timeout 210 "$adb" -s "$serial" shell am instrument -w -r \
    app.gbamaker.linklabtls/com.gitsnup.mgbaandroid.LinkTlsProviderInstrumentation >"$tmp/result" 2>&1 || run=$?
# Only closed-set provider result keys, and fixed capitalized markers.
sed -nE 's/^INSTRUMENTATION_RESULT: ((PRODUCTION|SOFTWARE|DIGEST_NONE|SIGN_RAW_PADDING|RAW_PADDING_ONLY|EC_P256_SHA256|EC_P256_RAW_SIGN)_(SETUP|PKCS1_CIPHER|RAW_CIPHER|RAW_SIGN|TLS1[23](_BAD_PIN)?)=[A-Z0-9_]{1,90})\r?$/\1/p' "$tmp/result"
if [[ "$run" != 0 ]] || ! grep -Eq '^INSTRUMENTATION_CODE: -1\r?$' "$tmp/result"; then
    echo 'FAIL Android provider probe did not pass its software/negative controls'; exit 1
fi
echo 'PASS provider matrix completed; inspect exact per-profile outcomes (game Link not tested)'
