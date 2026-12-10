#!/usr/bin/env bash
# Explicit QA only. No CPU emulation fallback, release keys, prod edits or uploads.
set -euo pipefail
cd "$(dirname "$0")"
[[ ${MAKER_LINK_KVM_QA:-} == 1 ]] || { echo 'Set MAKER_LINK_KVM_QA=1 to opt in to a fresh disposable AVD.' >&2; exit 64; }
[[ "$#" == 2 ]] || { echo 'Usage: run-sdk-link-kvm.sh /private/lab-player-output /private/prepared-desktop-work' >&2; exit 64; }
: "${ANDROID_SDK_ROOT:?}"
export ANDROID_SDK_ROOT="$(realpath "$ANDROID_SDK_ROOT")"
export ANDROID_HOME="$ANDROID_SDK_ROOT"
player="$(realpath "$1")"; peer="$(realpath "$2")"
[[ -f "$player/link-role1-qa.apk" && -f "$player/component.txt" && -f "$peer/link.so" && ! -e "$peer/host" ]] || {
    echo 'Use the lab fixture output and a freshly prepared desktop counterpart.' >&2; exit 64; }
[[ -c /dev/kvm && -r /dev/kvm && -w /dev/kvm ]] || {
    echo 'KVM preflight: /dev/kvm unavailable or inaccessible; no AVD was started.' >&2; exit 78; }
emu="$ANDROID_SDK_ROOT/emulator/emulator"
adb="$ANDROID_SDK_ROOT/platform-tools/adb"
sdk="$ANDROID_SDK_ROOT/cmdline-tools/latest/bin"
aapt="$ANDROID_SDK_ROOT/build-tools/35.0.0/aapt2"
[[ -x "$emu" && -x "$adb" && -x "$sdk/avdmanager" && -x "$aapt" ]] || {
    echo 'Install Emulator, platform-tools, cmdline-tools/latest, and build-tools 35.0.0.' >&2; exit 78; }
avdmanager="$(realpath "$sdk/avdmanager")"
if [[ "$avdmanager" != "$ANDROID_SDK_ROOT/cmdline-tools/"*/bin/avdmanager ]]; then
    echo 'AVD SDK preflight: cmdline-tools resolves outside the isolated SDK; copy latest into this SDK.' >&2
    exit 78
fi
API=28
image="system-images;android-$API;google_apis;x86_64"
if [[ ! -s "$ANDROID_SDK_ROOT/system-images/android-$API/google_apis/x86_64/system.img" ]]; then
    echo "AVD SDK preflight: no Android system.img for $image in the selected SDK." >&2
    exit 78
fi
"$emu" -accel-check | grep -Eiq 'KVM.*(usable|installed)' || {
    echo 'KVM preflight: Emulator did not confirm acceleration.' >&2; exit 78; }
umask 077
tmp="$(mktemp -d "${RUNNER_TEMP:-/tmp}/maker-sdk-link.XXXXXXXX")"
serial=emulator-${MAKER_LINK_AVD_PORT:-5580}
port="${serial#emulator-}"
[[ "$port" =~ ^[0-9]{4}$ ]] && (( port>=5554 && port<=5682 && !(port%2) )) || exit 64
unset ANDROID_SDK_HOME
export ANDROID_USER_HOME="$tmp/android-user"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
export ANDROID_AVD_HOME="$tmp/avd"
mkdir "$ANDROID_AVD_HOME" "$ANDROID_USER_HOME"
avd_name="maker-link-$BASHPID" # capture once, outside the pipeline/background subshells
pid=
cleanup(){
    if [[ -n "$pid" ]]; then
        timeout 5 "$adb" -s "$serial" emu kill >/dev/null 2>&1 || kill "$pid" 2>/dev/null || true
        wait "$pid" 2>/dev/null || true
    fi
    rm -rf -- "$tmp"
    rm -f -- "$peer/host/invite.txt" "$peer/host/lab-key.p12"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
"$aapt" dump badging "$player/link-role1-qa.apk" >"$tmp/badging"
grep -Eq "^package: name='app[.]gbamaker[.]game[.]g[0-9a-f]{16}'.* versionName='[0-9.]+-lab'" "$tmp/badging" || {
    echo 'Refusing a production package, only a -lab fixture can be installed.' >&2; exit 64; }
"$adb" start-server >/dev/null
if "$adb" devices | awk '$1 ~ /^emulator-/{found=1} END{exit(!found)}'; then
    echo 'An SDK AVD is already connected; this single-AVD lab did not change it.' >&2; exit 78
fi
if ! printf 'no\n' | "$avdmanager" create avd -n "$avd_name" -k "$image" >"$tmp/avd-create.log" 2>&1 \
        || [[ ! -f "$ANDROID_AVD_HOME/$avd_name.avd/config.ini" ]]; then
    echo "FAIL avd_create: avdmanager could not configure $image" >&2
    tail -25 "$tmp/avd-create.log" >&2
    exit 78
fi
"$emu" -avd "$avd_name" -port "$port" -accel on -no-snapshot -no-window \
    -noaudio -no-boot-anim -no-metrics -gpu swiftshader_indirect -memory 1536 -cores 2 -feature -Vulkan \
    >"$tmp/emulator.log" 2>&1 &
pid=$!
ready=0
end=$((SECONDS+150))
while ((SECONDS<end)); do
    kill -0 "$pid" 2>/dev/null || break
    if [[ "$(timeout 4 "$adb" -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" == 1 ]]; then
        ready=1; break
    fi
    sleep 2
done
if [[ "$ready" != 1 ]]; then
    echo 'FAIL avd_boot: bounded KVM boot did not complete'
    tail -15 "$tmp/emulator.log"
    exit 1
fi
echo 'PASS avd_boot: fresh Android API 28 x86_64 SDK AVD with KVM'
"$adb" -s "$serial" shell wm size 400x720
"$adb" -s "$serial" shell wm density 160
"$adb" -s "$serial" shell input keyevent 82
"$adb" -s "$serial" shell wm dismiss-keyguard || true
timeout 350 python3 -B sdk-link-android.py --adb "$adb" --serial "$serial" --player "$player" --peer "$peer" --private "$tmp"
