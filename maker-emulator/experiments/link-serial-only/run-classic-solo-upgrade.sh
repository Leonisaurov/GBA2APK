#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
[[ "${RUNNER_ENVIRONMENT:-}" == github-hosted && "${MAKER_BT_CLASSIC_DISPOSABLE:-0}" == 1 ]] || exit 64
: "${RUNNER_TEMP:?}" "${ANDROID_SDK_ROOT:?}"
sdk="$ANDROID_SDK_ROOT"
adb="$sdk/platform-tools/adb"
test -c /dev/kvm && test -r /dev/kvm && test -w /dev/kvm
if "$adb" devices | grep -Eq '^emulator-[0-9]+[[:space:]]'; then
    echo 'Refusing a runner with an existing AVD'; exit 64
fi
umask 077
lab="$(mktemp -d "$RUNNER_TEMP/maker-solo-upgrade.XXXXXXXX")"
pid=
cleanup(){
  if [[ -n "$pid" ]]; then
    timeout 8 "$adb" -s emulator-5558 emu kill >/dev/null 2>&1 || kill "$pid" 2>/dev/null || true
    wait "$pid" 2>/dev/null || true
  fi
  rm -rf -- "$lab"
}
trap cleanup EXIT
export ANDROID_USER_HOME="$lab/home" ANDROID_AVD_HOME="$lab/home/avd"
mkdir -p "$ANDROID_AVD_HOME"
export NATIVE_OUT="$lab/native" MGBA_BUILD_BASE="$lab/native" PLAYER_LIBRARIES="$lab/player-libs"
export GBA_LLVM="$sdk/ndk/28.1.13356709/toolchains/llvm/prebuilt/linux-x86_64/bin"
if ! bash ../../scripts/build-native.sh x86_64 >"$lab/pinned-native.log" 2>&1; then
  tail -45 "$lab/pinned-native.log" >&2; exit 1
fi
bash ../../scripts/build-direct-native.sh x86_64
export MAKER_BT_SOLO_UPGRADE_FIXTURE=1
unset MAKER_BT_GENERATED_CI
export MAKER_LINK_STABLE_QA_KEY="$lab/fixture.p12" MAKER_LINK_STABLE_QA_PASSWORD
MAKER_LINK_STABLE_QA_PASSWORD="$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')"
keytool -genkeypair -keyalg RSA -keysize 2048 -alias fixture -dname CN=MakerSoloDisposableUpgrade \
  -storetype PKCS12 -validity 2 -keystore "$MAKER_LINK_STABLE_QA_KEY" \
  -storepass:env MAKER_LINK_STABLE_QA_PASSWORD >/dev/null 2>&1
bt="$sdk/build-tools/35.0.0"
for rev in 201 202; do
  MAKER_BT_LAB_REVISION="$rev" bash build-classic-player-candidate.sh "$lab/v$rev"
  apk="$lab/v$rev/role0/link-role0-qa.apk"
  "$bt/aapt2" dump badging "$apk" >"$lab/badging"
  grep -Eq "versionCode='$rev'.*versionName='[0-9.]+-lab'" "$lab/badging"
  guard="$("$bt/aapt2" dump xmltree --file AndroidManifest.xml "$apk")"
  if grep -Eq 'LAB_CLASSIC_FIXTURE|android:debuggable.*=true' <<<"$guard"; then
    echo 'Refusing a debug or handoff Player in the upgrade gate';exit 64
  fi
  "$bt/apksigner" verify --print-certs "$apk" |
    sed -n 's/^Signer #1 certificate SHA-256 digest: //p' >"$lab/signature-$rev"
  grep -Eq '^[a-f0-9]{64}$' "$lab/signature-$rev"
done
cmp "$lab/signature-201" "$lab/signature-202"
cmp "$lab/v201/role0/component.txt" "$lab/v202/role0/component.txt"
unset MAKER_LINK_STABLE_QA_PASSWORD MAKER_LINK_STABLE_QA_KEY
printf 'no\n' | "$sdk/cmdline-tools/latest/bin/avdmanager" create avd --name maker-solo-upgrade \
  --package 'system-images;android-35;default;x86_64' --device pixel_2
"$sdk/emulator/emulator" -avd maker-solo-upgrade -port 5558 -accel on -gpu swiftshader_indirect \
  -no-window -noaudio -no-snapshot -no-boot-anim -no-metrics -cores 2 -memory 1536 >"$lab/emulator.log" 2>&1 &
pid=$!
for attempt in {1..75}; do
  kill -0 "$pid" || { echo 'Own emulator exited during boot'; exit 1; }
  [[ "$(timeout 4 "$adb" -s emulator-5558 shell getprop sys.boot_completed 2>/dev/null || true)" != 1 ]] || break
  sleep 2
done
[[ "$(timeout 8 "$adb" -s emulator-5558 shell getprop sys.boot_completed)" == 1 ]] || exit 1
"$adb" -s emulator-5558 shell wm dismiss-keyguard
mkdir "$lab/ui"
python3 -B sdk-link-classic-upgrade.py "$adb" "$lab/v201/role0" "$lab/v202/role0" "$lab/ui"
