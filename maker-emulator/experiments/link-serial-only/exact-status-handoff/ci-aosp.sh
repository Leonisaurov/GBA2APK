#!/usr/bin/env bash
# API 35 only: no production package, networking, ROM or native core is needed.
set -euo pipefail
cd "$(dirname "$0")"
branch=refs/heads/maker-link-status-handoff-exact-aosp
[[ ${GITHUB_ACTIONS:-} == true && ${GITHUB_REPOSITORY:-} == Leonisaurov/GBA2APK && ${GITHUB_REF:-} == "$branch" ]] || exit 64
: "${RUNNER_TEMP:?}" "${GITHUB_SHA:?}" "${JAVA_HOME_21_X64:?}"
[[ "$(git rev-parse HEAD)" == "$GITHUB_SHA" &&
   "$(git rev-parse HEAD^^{tree})" == 1cfa443d65d57f1e56f5cc8b628e9575181d0bb8 &&
   "$(git rev-parse HEAD^^^{tree})" == 01e3a28f8fadd0488374603e4042c3f6172995e3 ]] || exit 65
test -z "$(git diff --name-only HEAD^ HEAD | grep -Ev '^([.]github/workflows/maker-link-status-handoff-exact-aosp[.]yml|maker-emulator/experiments/link-serial-only/exact-status-handoff/[^/]+)$' || true)"
umask 077
bash check-receipt-host.sh
lab="$(mktemp -d "$RUNNER_TEMP/maker-exact-status.XXXXXXXX")"
port=5586
serial="emulator-$port"
pid=
adb_started=0
cleanup(){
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
"$sdkman" --sdk_root="$ANDROID_SDK_ROOT" platform-tools emulator 'platforms;android-35' 'build-tools;35.0.0' "$image"
export ANDROID_SDK35_DIR="$ANDROID_SDK_ROOT/platforms/android-35"
export ANDROID_SDK35_BUILD_TOOLS="$ANDROID_SDK_ROOT/build-tools/35.0.0"
# ADB classifies ADB_SERVER_SOCKET=tcp:<host>:<port> as a remote server,
# even for loopback, and refuses to launch adb 37. Use a local port instead.
unset ADB_SERVER_SOCKET ANDROID_ADB_SERVER_ADDRESS ANDROID_ADB_SERVER_PORT ADB_VENDOR_KEYS ANDROID_SERIAL
export LINK_STATUS_REAL_ADB="$ANDROID_SDK_ROOT/platform-tools/adb"
export LINK_STATUS_ADB_PORT=5068 ADB_LOCAL_TRANSPORT_MAX_PORT=$((port+1))
export HOME="$lab/home"
mkdir -p "$HOME"
export ADB="$lab/adb"
cat >"$ADB" <<'SH'
#!/usr/bin/env bash
unset ADB_SERVER_SOCKET ANDROID_ADB_SERVER_ADDRESS ANDROID_ADB_SERVER_PORT
exec "$LINK_STATUS_REAL_ADB" -P "$LINK_STATUS_ADB_PORT" "$@"
SH
chmod 700 "$ADB"
"$ADB" version
python3 - "$LINK_STATUS_ADB_PORT" <<'PYADB'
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
export ANDROID_ADB_SERVER_PORT="$LINK_STATUS_ADB_PORT"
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
MAKER_EXACT_STATUS_QA=1 bash build-sdk35.sh "$lab/probe.apk"
printf 'no\n' | "$ANDROID_SDK_ROOT/cmdline-tools/latest/bin/avdmanager" create avd \
    --name maker-exact-status --package "$image" --device pixel_2
"$emu" -avd maker-exact-status -port "$port" -accel "$accel" -gpu swiftshader_indirect \
    -no-window -noaudio -no-snapshot -no-boot-anim -no-metrics -cores 2 -memory 2048 >"$lab/emulator.log" 2>&1 &
pid=$!
booted=0
for ((i=0; i<boot_attempts; i++)); do
    if [[ "$(timeout 3 "$ADB" -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" == 1 ]]; then
        booted=1; break
    fi
    kill -0 "$pid" 2>/dev/null || break
    sleep 2
done
((booted)) || {
    tail -n 30 "$lab/emulator.log" >&2
    timeout 5 "$ADB" devices -l >&2 || true
    exit 1
}
timeout 10 "$ADB" -s "$serial" shell wm dismiss-keyguard >/dev/null
bash run-avd.sh "$serial" "$lab/probe.apk"
