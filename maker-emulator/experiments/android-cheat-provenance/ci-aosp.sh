#!/usr/bin/env bash
# API 35 only. Treat all generated binaries as disposable; guest has no Internet permission.
set -euo pipefail
cd "$(dirname "$0")"
branch=refs/heads/maker-cheat-provenance-exact-aosp
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_REPOSITORY:-} == Leonisaurov/GBA2APK && ${GITHUB_REF:-} == "$branch" ]] || exit 64
: "${RUNNER_TEMP:?}" "${GITHUB_SHA:?}" "${JAVA_HOME_21_X64:?}"
[[ "$(git rev-parse HEAD)" == "$GITHUB_SHA" && "$(git rev-parse HEAD^)" == 00ccb8f4fa63800f11c2ae341cfedd44c8a87984 ]] || exit 65
test -z "$(git diff --name-only HEAD^ HEAD | grep -Ev '^([.]github/workflows/maker-cheat-provenance-exact-aosp[.]yml|maker-emulator/experiments/android-cheat-provenance/[^/]+)$' || true)"
umask 077
lab="$(mktemp -d "$RUNNER_TEMP/maker-cheat-provenance.XXXXXXXX")"
port=5582
serial="emulator-$port"
pid=
adb_started=0
cleanup(){
    rc=$?
    if ((rc)); then
        [[ ! -f "$lab/emulator.log" ]] || tail -n 50 "$lab/emulator.log" >&2
        if ((adb_started)); then
            timeout 8 "$ADB" -s "$serial" logcat -d -t 120 >&2 || true
        fi
    fi
    if [[ -n "$pid" ]]; then timeout 8 "$ADB" -s "$serial" emu kill >/dev/null 2>&1 || kill -TERM "$pid" 2>/dev/null || true; fi
    if ((adb_started)); then timeout 8 "$ADB" kill-server >/dev/null 2>&1 || true; fi
    rm -rf -- "$lab"
}
trap cleanup EXIT
runner_sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:?}}"
export JAVA_HOME="$JAVA_HOME_21_X64" PATH="$JAVA_HOME_21_X64/bin:$PATH"
export ANDROID_SDK_ROOT="$lab/sdk" ANDROID_HOME="$lab/sdk"
export ANDROID_USER_HOME="$lab/android-user" ANDROID_AVD_HOME="$lab/avd" ANDROID_EMULATOR_HOME="$lab/android-user"
unset ANDROID_SDK_HOME
mkdir -p "$ANDROID_SDK_ROOT/cmdline-tools" "$ANDROID_USER_HOME" "$ANDROID_AVD_HOME"
cp -aL --reflink=auto "$runner_sdk/cmdline-tools/latest" "$ANDROID_SDK_ROOT/cmdline-tools/latest"
cp -aL "$runner_sdk/licenses" "$ANDROID_SDK_ROOT/"
sdkman="$ANDROID_SDK_ROOT/cmdline-tools/latest/bin/sdkmanager"
image='system-images;android-35;default;x86_64'
"$sdkman" --sdk_root="$ANDROID_SDK_ROOT" platform-tools emulator 'platforms;android-35' 'build-tools;35.0.0' 'ndk;28.1.13356709' 'cmake;3.22.1' "$image"
export ANDROID_SDK35_DIR="$ANDROID_SDK_ROOT/platforms/android-35"
export ANDROID_SDK35_BUILD_TOOLS="$ANDROID_SDK_ROOT/build-tools/35.0.0"
export ADB="$ANDROID_SDK_ROOT/platform-tools/adb"
emu="$ANDROID_SDK_ROOT/emulator/emulator"
# An isolated ADB server for this disposable device; the host default remains untouched.
unset ADB_SERVER_SOCKET
export ANDROID_ADB_SERVER_PORT=5038 ADB_LOCAL_TRANSPORT_MAX_PORT=5583
timeout 20 "$ADB" start-server
adb_started=1
# Use accelerator access already granted by the runner; never change host permissions.
accel=off
boot_attempts=260
if [[ -c /dev/kvm && -r /dev/kvm && -w /dev/kvm ]] &&
    "$emu" -accel-check | grep -Eiq 'KVM.*usable'; then
    accel=on
    boot_attempts=100
fi
if [[ "$accel" == off ]]; then export ANDROID_I_WANT_MY_TCG=yes; fi
printf 'Isolated AVD acceleration: %s\n' "$accel"
export NATIVE_OUT="$lab/native" MGBA_BUILD_BASE="$lab/native" PLAYER_LIBRARIES="$lab/player-libs"
export MGBA_ANDROID_SRC="$NATIVE_OUT/upstream" SDL2_SRC="$NATIVE_OUT/SDL2-2.30.9" NATIVE_JOBS=2
(
  cd ../..
  bash scripts/build-native.sh x86_64
  bash scripts/build-direct-native.sh x86_64
)
MAKER_CHEAT_PROVENANCE_QA=1 bash build-sdk35.sh "$lab/probe.apk"
printf 'no\n' | "$ANDROID_SDK_ROOT/cmdline-tools/latest/bin/avdmanager" create avd \
    --name maker-cheat-provenance --package "$image" --device pixel_2
"$emu" -avd maker-cheat-provenance -port "$port" -accel "$accel" -gpu swiftshader_indirect \
    -no-window -noaudio -no-snapshot -no-boot-anim -no-metrics -cores 2 -memory 2048 >"$lab/emulator.log" 2>&1 &
pid=$!
booted=0
for ((i=0; i<boot_attempts; i++)); do
    if [[ "$(timeout 3 "$ADB" -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" == 1 ]]; then
        services="$(timeout 5 "$ADB" -s "$serial" shell cmd -l 2>/dev/null | tr -d '\r' || true)"
        if grep -qxE '[[:space:]]+activity' <<<"$services" &&
           grep -qxE '[[:space:]]+package' <<<"$services" &&
           grep -qxE '[[:space:]]+window' <<<"$services" &&
           grep -qxE '[[:space:]]+connectivity' <<<"$services"; then
            booted=1; break
        fi
    fi
    kill -0 "$pid" 2>/dev/null || break
    sleep 2
done
((booted)) || { printf 'Android boot or required services not ready\n%s\n' "${services:-}" >&2; exit 1; }
timeout 10 "$ADB" -s "$serial" shell wm dismiss-keyguard >/dev/null
# The AOSP image may not provide a telephony service (svc data needs it).
# Disable the guest radios through ConnectivityService instead, then report routes.
if grep -qxE '[[:space:]]+wifi' <<<"$services"; then
    timeout 10 "$ADB" -s "$serial" shell svc wifi disable
fi
timeout 10 "$ADB" -s "$serial" shell cmd connectivity airplane-mode enable
[[ "$(timeout 10 "$ADB" -s "$serial" shell settings get global airplane_mode_on | tr -d '\r')" == 1 ]]
for family in -4 -6; do
    guest_routes="$(timeout 10 "$ADB" -s "$serial" shell ip "$family" route show table all | tr -d '\r')"
    if grep -Eq '^default([[:space:]]|$)' <<<"$guest_routes"; then
        printf 'Guest %s has a default route; the probe APK has no INTERNET permission.\n' "$family"
        grep -E '^default([[:space:]]|$)' <<<"$guest_routes"
    else
        printf 'Guest %s has no default route.\n' "$family"
    fi
done
# run-avd checks the merged APK manifest, ensuring no Internet permission even
# if a guest Ethernet route exists. The probe injects only in-memory data.
timeout 10 "$ADB" -s "$serial" shell settings put secure immersive_mode_confirmations confirmed
timeout 10 "$ADB" -s "$serial" shell wm size 400x720
timeout 10 "$ADB" -s "$serial" shell wm density 160
bash run-avd.sh "$serial" "$lab/probe.apk"
