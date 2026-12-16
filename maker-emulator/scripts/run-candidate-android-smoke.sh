#!/usr/bin/env bash
# Only the opt-in candidate job may execute the device workflow.
set -euo pipefail
: "${ANDROID_SDK_ROOT:?}" "${RUNNER_TEMP:?}"
[[ "${GITHUB_ACTIONS:-}" = true && "${GITHUB_REPOSITORY:-}" = Leonisaurov/GBA2APK &&
   "${GITHUB_REF:-}" = refs/heads/maker-hid-link-combined && $# = 1 && -s "$1" ]]
apk=$(realpath -e "$1")
sdk=$ANDROID_SDK_ROOT
export ANDROID_HOME=$sdk
work=$(mktemp -d "$RUNNER_TEMP/maker-candidate-avd.XXXXXXXX")
export ANDROID_USER_HOME="$work/user" ANDROID_AVD_HOME="$work/avd"
export ANDROID_SERIAL=emulator-5566 PATH="$sdk/platform-tools:$PATH"
mkdir -p "$ANDROID_USER_HOME" "$ANDROID_AVD_HOME"
pid=
cleanup(){
    if [[ -n "$pid" ]]; then
        timeout 8 adb -s "$ANDROID_SERIAL" emu kill >/dev/null 2>&1 || kill -TERM "$pid" 2>/dev/null || :
        for attempt in {1..20}; do kill -0 "$pid" 2>/dev/null || break; sleep .25; done
        kill -TERM "$pid" 2>/dev/null || :
        wait "$pid" 2>/dev/null || :
    fi
    rm -rf -- "$work"
}
trap cleanup EXIT
trap '[[ ! -f "$work/emulator.log" ]] || tail -30 "$work/emulator.log" >&2' ERR
sdkmanager --sdk_root="$sdk" 'platform-tools' 'emulator' 'system-images;android-35;default;x86_64'
test -s "$sdk/system-images/android-35/default/x86_64/system.img"
# avdmanager resolves packages relative to its own command-line tools.
manager="$(readlink -f "$(command -v avdmanager)")"
tools_root="$(dirname "$(dirname "$manager")")"
[[ -x "$tools_root/bin/avdmanager" && -d "$tools_root/lib" ]]
mkdir -p "$sdk/cmdline-tools"
cp -aL --reflink=auto "$tools_root" "$sdk/cmdline-tools/runtime-smoke"
printf 'no\n' | "$sdk/cmdline-tools/runtime-smoke/bin/avdmanager" create avd --name maker-candidate-smoke \
    --package 'system-images;android-35;default;x86_64' --device pixel_2
adb start-server
[[ -z "$(adb devices | awk 'NR>1 && NF>0 {print $1}')" ]]
accel=off
if [[ -c /dev/kvm && -r /dev/kvm && -w /dev/kvm ]] &&
   timeout 10 "$sdk/emulator/emulator" -accel-check >"$work/accel.log" 2>&1 &&
   grep -Eiq '^KVM([[:space:]]+\([^)]*\))?[[:space:]]+(installed and[[:space:]]+)?is[[:space:]]+(usable[.]?)$' "$work/accel.log"; then
    accel=on
fi
# The official emulator now requires explicit software CPU opt-in on
# runners without usable KVM; do not change device permissions.
if [[ "$accel" = off ]]; then export ANDROID_I_WANT_MY_TCG=yes; fi
"$sdk/emulator/emulator" -avd maker-candidate-smoke -port 5566 -accel "$accel" \
    -gpu swiftshader_indirect -no-window -noaudio -no-snapshot -no-boot-anim -no-metrics \
    -cores 2 -memory 2304 >"$work/emulator.log" 2>&1 &
pid=$!
prop(){ timeout 8 adb -s "$ANDROID_SERIAL" shell getprop "$1" | tr -d '\r'; }
deadline=$((SECONDS+650))
ready=false
while (( SECONDS < deadline )); do
    if [[ "$(prop sys.boot_completed || :)" = 1 && "$(prop ro.kernel.qemu || :)" = 1 ]] &&
       timeout 12 adb -s "$ANDROID_SERIAL" shell cmd package resolve-activity --brief \
        -a android.intent.action.MAIN -c android.intent.category.HOME | grep -q '/'; then
        ready=true; break
    fi
    kill -0 "$pid" 2>/dev/null || break
    sleep 3
done
[[ "$ready" = true && "$(prop ro.build.version.sdk)" = 35 ]]
timeout 15 adb shell input keyevent KEYCODE_WAKEUP
timeout 15 adb shell wm dismiss-keyguard
timeout 15 adb shell cmd connectivity airplane-mode enable
timeout 15 adb shell svc wifi disable
ready=false
for attempt in {1..25}; do
    airplane="$(timeout 8 adb shell cmd connectivity airplane-mode | tr -d '\r' || :)"
    wifi="$(timeout 8 adb shell cmd wifi status | tr -d '\r' || :)"
    if [[ "$airplane" = enabled && "${wifi%%$'\n'*}" = 'Wifi is disabled' ]] &&
       timeout 8 adb shell 'test -d /sdcard/Download && test -w /sdcard/Download'; then
        ready=true; break
    fi
    sleep 3
done
if [[ "$ready" != true ]]; then
    echo 'Guest Downloads or verified airplane mode unavailable; no device smoke attempted.' >&2
    exit 24
fi
timeout 600 python3 scripts/smoke-maker.py --maker "$apk" --apksigner "$sdk/build-tools/35.0.0/apksigner"
echo "MAKER_CANDIDATE_ANDROID_SMOKE_OK $GITHUB_SHA"
