#!/usr/bin/env bash
# Runs only from the dedicated GitHub Actions branch. No release or artifact step.
set -euo pipefail
cd "$(dirname "$0")"
[[ ${GITHUB_ACTIONS:-} == true &&
   ${GITHUB_REPOSITORY:-} == Leonisaurov/GBA2APK &&
   ${GITHUB_REF:-} == refs/heads/maker-link-recovery-lifecycle-aosp ]] || {
    echo 'Use the dedicated GitHub AOSP Link lifecycle lab only.' >&2; exit 64;
}
: "${RUNNER_TEMP:?}" "${GITHUB_SHA:?}" "${JAVA_HOME_21_X64:?}"
top="$(git rev-parse --show-toplevel)"
[[ "$GITHUB_SHA" == "$(git rev-parse HEAD)" ]] || { echo 'Unexpected checkout SHA.' >&2; exit 65; }
test -c /dev/kvm || { echo 'This lab needs runner KVM; no fallback.' >&2; exit 78; }
echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' |
  sudo tee /etc/udev/rules.d/99-maker-lifecycle-kvm.rules >/dev/null
sudo udevadm control --reload-rules
sudo udevadm trigger --name-match=kvm
for i in {1..20}; do
    if [[ -r /dev/kvm && -w /dev/kvm ]]; then break; fi
    sleep 1
done
[[ -r /dev/kvm && -w /dev/kvm ]] || exit 78
umask 077
lab="$(mktemp -d "$RUNNER_TEMP/maker-recovery-lifecycle.XXXXXXXX")"
serial=emulator-5580
emu_pid=
cleanup() {
    if [[ -n "$emu_pid" ]]; then
        timeout 8 "$adb" -s "$serial" emu kill >/dev/null 2>&1 || kill -TERM "$emu_pid" 2>/dev/null || true
        wait "$emu_pid" 2>/dev/null || true
    fi
    rm -rf -- "$lab"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

# Archive only tracked inputs from this exact branch, never caller cart/storage.
mkdir "$lab/source"
git -C "$top" archive "$GITHUB_SHA" maker-emulator/player maker-emulator/shared maker-emulator/scripts     maker-emulator/experiments/link-serial-only | tar -x -C "$lab/source"
if find "$lab/source" -type l -print -quit | grep -q . ||
   find "$lab/source" -type f | grep -Ei '\.(gba|agb|gbc?|apk|aab|sav|p12|jks|keystore|key|pem|dex|so|zip)$' >/dev/null; then
    echo 'Refused a symlink or retained game, APK, save, library or signing file in the lab source.' >&2
    exit 65
fi

probe="$lab/source/maker-emulator/experiments/link-serial-only/recovery-window"
bash "$probe/check-lifecycle-receipt-host.sh"

runner_sdk="${ANDROID_SDK_ROOT:-${ANDROID_HOME:?No runner SDK}}"
export JAVA_HOME="$JAVA_HOME_21_X64"
export PATH="$JAVA_HOME/bin:$PATH" KEYTOOL="$JAVA_HOME/bin/keytool"
export ANDROID_SDK_ROOT="$lab/sdk" ANDROID_HOME="$lab/sdk"
export ANDROID_USER_HOME="$lab/android-user" ANDROID_AVD_HOME="$lab/avd"
export ANDROID_EMULATOR_HOME="$ANDROID_USER_HOME"
unset ANDROID_SDK_HOME
mkdir -p "$ANDROID_SDK_ROOT/cmdline-tools" "$ANDROID_USER_HOME" "$ANDROID_AVD_HOME"
cp -aL --reflink=auto "$runner_sdk/cmdline-tools/latest" "$ANDROID_SDK_ROOT/cmdline-tools/latest"
sdkman="$ANDROID_SDK_ROOT/cmdline-tools/latest/bin/sdkmanager"
yes | "$sdkman" --sdk_root="$ANDROID_SDK_ROOT" --licenses >/dev/null || true
image='system-images;android-35;default;x86_64'
"$sdkman" --sdk_root="$ANDROID_SDK_ROOT" 'platform-tools' 'emulator' 'platforms;android-35'     'build-tools;35.0.0' 'cmake;3.22.1' 'ndk;28.1.13356709' "$image"
export ANDROID_SDK35_DIR="$ANDROID_SDK_ROOT/platforms/android-35"
export ANDROID_SDK35_BUILD_TOOLS="$ANDROID_SDK_ROOT/build-tools/35.0.0"
export GBA_LLVM="$ANDROID_SDK_ROOT/ndk/28.1.13356709/toolchains/llvm/prebuilt/linux-x86_64/bin"
test -s "$ANDROID_SDK35_DIR/android.jar"
test -s "$ANDROID_SDK_ROOT/system-images/android-35/default/x86_64/system.img"
adb="$ANDROID_SDK_ROOT/platform-tools/adb"
emu="$ANDROID_SDK_ROOT/emulator/emulator"
"$emu" -accel-check | grep -Eiq 'KVM.*(usable|installed)' || exit 78
echo 'PASS isolated SDK35 AOSP x86_64 inputs and KVM verified'

# Actual mGBA/libmain.so from the already pinned, digest-checking build scripts.
export NATIVE_OUT="$lab/native" MGBA_BUILD_BASE="$lab/native" NATIVE_JOBS=2
export PLAYER_LIBRARIES="$lab/fixture-libs" MAKER_PLAYER_FIXTURE_LIBS="$lab/fixture-libs"
scripts="$lab/source/maker-emulator/scripts"
bash "$scripts/build-native.sh" x86_64 >"$lab/native.log" 2>&1 || { tail -n 35 "$lab/native.log" >&2; exit 1; }
bash "$scripts/build-direct-native.sh" x86_64
test -s "$PLAYER_LIBRARIES/x86_64/libmain.so"
apk="$lab/link-recovery-lifecycle-local.apk"
MAKER_RECOVERY_LIFECYCLE_QA=1 bash "$probe/check-activity-sdk35.sh" "$apk"
"$ANDROID_SDK35_BUILD_TOOLS/aapt2" dump badging "$apk" >"$lab/badging"
grep -Eq "^package: name='app[.]gbamaker[.]recoverylifecyclelab'" "$lab/badging"
grep -Fxq "native-code: 'x86_64'" "$lab/badging"

printf 'no\n' | "$ANDROID_SDK_ROOT/cmdline-tools/latest/bin/avdmanager" create avd \
    --name maker-recovery-lifecycle --package "$image" --device pixel_2
"$emu" -avd maker-recovery-lifecycle -port 5580 -accel on -gpu swiftshader_indirect \
    -no-window -noaudio -no-snapshot -no-boot-anim -no-metrics -cores 2 -memory 2048 >"$lab/emulator.log" 2>&1 &
emu_pid=$!
booted=0
for i in {1..90}; do
    if [[ "$(timeout 3 "$adb" -s "$serial" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" == 1 ]]; then
        booted=1; break
    fi
    kill -0 "$emu_pid" 2>/dev/null || break
    sleep 2
done
((booted)) || { echo 'AOSP35 failed to boot before the deadline.' >&2; tail -n 20 "$lab/emulator.log" >&2; exit 1; }
timeout 10 "$adb" -s "$serial" shell wm dismiss-keyguard >/dev/null
export ADB="$adb"
bash "$probe/run-activity-lifecycle-avd.sh" "$serial" "$apk"
