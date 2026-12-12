#!/usr/bin/env bash
# API 35 only. Treat all generated binaries as disposable; guest has no Internet permission.
set -euo pipefail
cd "$(dirname "$0")"
branch=refs/heads/maker-hid-link-combined-exact-aosp
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_REPOSITORY:-} == Leonisaurov/GBA2APK && ${GITHUB_REF:-} == "$branch" ]] || exit 64
: "${RUNNER_TEMP:?}" "${GITHUB_SHA:?}" "${JAVA_HOME_21_X64:?}"
[[ "$(git rev-parse HEAD)" == "$GITHUB_SHA" &&
   "$(git rev-parse HEAD^)" == e5807c93efe2d9d8e986af4bf51de8c0afd49c5b &&
   "$(git rev-parse HEAD^^{tree})" == fa0094aea6cb840237eb357cc641a1a3a3382366 ]] || exit 65
test -z "$(git diff --name-only HEAD^ HEAD | grep -Ev '^([.]github/workflows/maker-hid-link-combined-exact-aosp[.]yml|maker-emulator/experiments/android-hid-link-combined/((gamepad|wifi)/)?[^/]+)$' || true)"
git diff --quiet HEAD^ -- ../../player ../../shared ../../scripts
test "$(git hash-object gamepad/GamepadApiProbe.java)" = 57ebafa6729c3dd0af6602e0b032fb333afafa4d
test "$(git hash-object wifi/ExactStatusHandoffProbe.java)" = 44c4da9ebf7af551910590213acacdc51ee40f11
bash wifi/check-receipt-host.sh
umask 077
lab="$(mktemp -d "$RUNNER_TEMP/maker-hid-link-combined.XXXXXXXX")"
port=5594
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
# ADB classifies ADB_SERVER_SOCKET=tcp:<host>:<port> as a remote server,
# even for loopback, and refuses to launch adb 37. Use a local port instead.
unset ADB_SERVER_SOCKET ANDROID_ADB_SERVER_ADDRESS ANDROID_ADB_SERVER_PORT ADB_VENDOR_KEYS ANDROID_SERIAL
export LINK_GAMEPAD_REAL_ADB="$ANDROID_SDK_ROOT/platform-tools/adb"
export LINK_GAMEPAD_ADB_PORT=5072 ADB_LOCAL_TRANSPORT_MAX_PORT=$((port+1))
export HOME="$lab/home"
mkdir -p "$HOME"
export ADB="$lab/adb"
cat >"$ADB" <<'SH'
#!/usr/bin/env bash
unset ADB_SERVER_SOCKET ANDROID_ADB_SERVER_ADDRESS ANDROID_ADB_SERVER_PORT
exec "$LINK_GAMEPAD_REAL_ADB" -P "$LINK_GAMEPAD_ADB_PORT" "$@"
SH
chmod 700 "$ADB"
"$ADB" version
python3 - "$LINK_GAMEPAD_ADB_PORT" <<'PYADB'
import socket, sys
with socket.socket() as listener:
    listener.bind(("127.0.0.1", int(sys.argv[1])))
PYADB
"$ADB" start-server
adb_started=1
# Verify the daemon responds through the same wrapper used for every later ADB command.
"$ADB" devices -l | tee "$lab/adb-startup"
grep -Fxq 'List of devices attached' "$lab/adb-startup"
! grep -Eq '^[^[:space:]]+[[:space:]]+(device|offline|unauthorized)' "$lab/adb-startup" || exit 66
# Let the emulator notify the private ADB server without changing client invocation.
export ANDROID_ADB_SERVER_PORT="$LINK_GAMEPAD_ADB_PORT"
emu="$ANDROID_SDK_ROOT/emulator/emulator"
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
MAKER_GAMEPAD_API_QA=1 bash gamepad/build-sdk35.sh "$lab/gamepad.apk"
MAKER_EXACT_STATUS_QA=1 bash wifi/build-sdk35.sh "$lab/wifi.apk"
printf 'no\n' | "$ANDROID_SDK_ROOT/cmdline-tools/latest/bin/avdmanager" create avd \
    --name maker-hid-link-combined --package "$image" --device pixel_2
"$emu" -avd maker-hid-link-combined -port "$port" -accel "$accel" -gpu swiftshader_indirect \
    -no-window -noaudio -no-snapshot -no-boot-anim -no-metrics -cores 2 -memory 2048 >"$lab/emulator.log" 2>&1 &
pid=$!
guest(){ timeout -k 3 10 "$ADB" -s "$serial" shell "$@"; }
guest_retry(){
    local attempt
    for attempt in 1 2 3; do
        if guest "$@"; then return 0; fi
        printf 'Guest shell attempt %d failed: %s\n' "$attempt" "$*" >&2
        if ((attempt < 3)); then sleep 3; fi
    done
    return 1
}
booted=0
stable=0
for ((i=0; i<boot_attempts; i++)); do
    # Boot property and service registration alone can precede Binder stability.
    if [[ "$(guest getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" == 1 ]] &&
       guest pm path android 2>/dev/null | tr -d '\r' | grep -E '^package:' >/dev/null &&
       [[ "$(guest am get-current-user 2>/dev/null | tr -d '\r' || true)" =~ ^[0-9]+$ ]]; then
        stable=$((stable + 1))
        if ((stable >= 2)); then booted=1; break; fi
    else
        stable=0
    fi
    kill -0 "$pid" 2>/dev/null || break
    sleep 2
done
((booted)) || { echo 'Android boot, PackageManager or ActivityManager not stable' >&2; exit 1; }
guest_retry wm dismiss-keyguard
guest_retry settings put secure immersive_mode_confirmations confirmed
guest_retry wm size 400x720
guest_retry wm density 160
status=0
bash gamepad/run-avd.sh "$serial" "$lab/gamepad.apk" || status=1
bash wifi/run-avd.sh "$serial" "$lab/wifi.apk" || status=1
((status==0))
printf '%s\n' 'MAKER_COMBINED_CANDIDATE_ANDROID_OK: Window API + scoped Wi-Fi status'
