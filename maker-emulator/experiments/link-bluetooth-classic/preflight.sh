#!/usr/bin/env bash
# Only a disposable CI runner; never attach to an existing/personal emulator.
set -euo pipefail
cd "$(dirname "$0")"
[[ "${MAKER_BT_CLASSIC_DISPOSABLE:-}" == 1 && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || {
  echo 'Refusing to manage AVDs outside a disposable GitHub-hosted runner' >&2; exit 64; }
: "${ANDROID_SDK_ROOT:?}" "${RUNNER_TEMP:?}"
test -c /dev/kvm && test -r /dev/kvm && test -w /dev/kvm
sdk="$ANDROID_SDK_ROOT"
adb="$sdk/platform-tools/adb"
emulator="$sdk/emulator/emulator"
netsim="${MAKER_BT_NETSIM_CLI:-$sdk/emulator/netsim}"
avdmanager="$sdk/cmdline-tools/latest/bin/avdmanager"
[[ -x "$emulator" ]] || { echo 'INCONCLUSIVE: emulator executable unavailable'; exit 1; }
[[ -x "$sdk/emulator/netsimd" ]] || { echo 'INCONCLUSIVE: SDK netsimd executable unavailable'; exit 1; }
if [[ "$netsim" != "$sdk/emulator/netsim" ]]; then
  [[ "$netsim" == "$RUNNER_TEMP/maker-classic-cli/netsim" && -x "$netsim" ]] ||
    { echo 'INCONCLUSIVE: refusing unexpected netsim CLI path'; exit 1; }
  printf '%s  %s\n' 829a677717f262d7aff69e4fb4e6d6ca7e07a4cc8a729e20b88b4b36730a464a "$netsim" | sha256sum --check
fi
# The no-AVD version wrapper selects desktop QEMU and can fail loading
# libpulse even when the headless emulator is usable. Trust the SDK package
# metadata only for the version gate; real capability is proved after boot.
emulator_version="$(python3 topology.py --sdk-version "$sdk/emulator/source.properties")"
printf 'Android Emulator SDK revision: %s\n' "$emulator_version"
umask 077
lab="$(mktemp -d "$RUNNER_TEMP/maker-bt-classic.XXXXXXXX")"
export ANDROID_USER_HOME="$lab/android" ANDROID_AVD_HOME="$lab/android/avd" ANDROID_TMP="$lab/tmp"
# AOSP's Rust CLI resolves the daemon INI via std::env::temp_dir().
export TMPDIR="$ANDROID_TMP"
mkdir -p "$ANDROID_AVD_HOME" "$ANDROID_TMP"
declare -a pids=()
declare -a launched_ports=()
cleanup() {
  local result="$?"
  set +e
  trap - EXIT
  for port in "${launched_ports[@]}"; do timeout 6 "$adb" -s "emulator-$port" emu kill >/dev/null 2>&1; done
  for pid in "${pids[@]}"; do
    for i in {1..12}; do kill -0 "$pid" 2>/dev/null || break; sleep .25; done
    kill -TERM -- "-$pid" 2>/dev/null
    for i in {1..12}; do kill -0 "$pid" 2>/dev/null || break; sleep .25; done
    kill -KILL -- "-$pid" 2>/dev/null
    wait "$pid" 2>/dev/null
  done
  rm -rf -- "$lab"
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
devices="$(timeout 12 "$adb" devices)"
if grep -Eq '^emulator-[0-9]+[[:space:]]' <<<"$devices"; then
  echo 'Refusing nonempty emulator list before this disposable run' >&2; exit 1
fi
bash build.sh "$lab/apk"
if [[ "${MAKER_BT_GENERATED_CI:-0}" == 1 && "${MAKER_BT_CLIPBOARD_CI:-0}" == 1 ]]; then
  echo 'Dispatch only one generated Player tier per AVD run' >&2
  exit 64
fi
if [[ "${MAKER_BT_GENERATED_CI:-0}" == 1 || "${MAKER_BT_CLIPBOARD_CI:-0}" == 1 ]]; then
  export NATIVE_OUT="$lab/native" MGBA_BUILD_BASE="$lab/native" PLAYER_LIBRARIES="$lab/player-libs"
  export GBA_LLVM="$sdk/ndk/28.1.13356709/toolchains/llvm/prebuilt/linux-x86_64/bin"
  if ! bash ../../scripts/build-native.sh x86_64 >"$lab/native-build.log" 2>&1; then
    tail -45 "$lab/native-build.log" >&2; exit 1
  fi
  bash ../../scripts/build-direct-native.sh x86_64
  if [[ "${MAKER_BT_CLIPBOARD_CI:-0}" == 1 ]]; then
    export MAKER_LINK_STABLE_QA_KEY="$lab/upgrade-fixture.p12" MAKER_LINK_STABLE_QA_PASSWORD
    MAKER_LINK_STABLE_QA_PASSWORD="$(python3 -c 'import secrets;print(secrets.token_urlsafe(24))')"
    keytool -genkeypair -keyalg RSA -keysize 2048 -alias fixture -dname CN=DisposableClassicUpgrade \
      -validity 2 -storetype PKCS12 -keystore "$MAKER_LINK_STABLE_QA_KEY" \
      -storepass:env MAKER_LINK_STABLE_QA_PASSWORD >/dev/null 2>&1
    for rev in 201 202; do
      MAKER_BT_LAB_REVISION="$rev" bash ../link-serial-only/build-classic-player-candidate.sh "$lab/v$rev"
    done
    unset MAKER_LINK_STABLE_QA_PASSWORD MAKER_LINK_STABLE_QA_KEY
    bash ../link-serial-only/build-classic-clipboard-relay.sh "$lab/relay"
    for role in 0 1; do
      for rev in 201 202; do
        candidate="$lab/v$rev/role$role/link-role$role-qa.apk"
        tree="$("$sdk/build-tools/35.0.0/aapt2" dump xmltree --file AndroidManifest.xml "$candidate")"
        if grep -Eq 'LAB_CLASSIC_FIXTURE|android:debuggable.*=true' <<<"$tree"; then
          echo 'Refusing a debug Player in the normal clipboard gate'; exit 1
        fi
      done
    done
  else
    bash ../link-serial-only/build-classic-player-candidate.sh "$lab/generated"
  fi
fi
for name in classic-host classic-guest; do
  printf 'no\n' | timeout 45 "$avdmanager" create avd --name "$name" \
    --package 'system-images;android-35;default;x86_64' --device pixel_2
done
# Some emulator distributions disable the developer inventory frontend by
# default. Enable only the feature declared in this very SDK installation,
# on these temporary AVD launches (never write global advancedFeatures.ini).
inventory_feature=()
if grep -Eq '^[[:space:]]*NetsimCliUi[[:space:]]*=' "$sdk/emulator/lib/advancedFeatures.ini"; then
  inventory_feature=(-feature NetsimCliUi)
  echo 'Requesting the SDK-declared NetsimCliUi on both temporary AVDs'
else
  echo 'SDK does not declare NetsimCliUi in advancedFeatures.ini; testing defaults'
fi
launch() {
  local name="$1" port="$2"
  setsid "$emulator" -avd "$name" -port "$port" -accel on -gpu swiftshader_indirect \
    -no-window -noaudio -no-snapshot -no-boot-anim -no-metrics -cores 2 -memory 2048 \
    "${inventory_feature[@]}" >"$lab/$name.log" 2>&1 &
  pids+=("$!"); launched_ports+=("$port")
}
launch classic-host 5558
launch classic-guest 5560
deadline=$((SECONDS+190))
while ((SECONDS<deadline)); do
  for i in "${!pids[@]}"; do
    pid="${pids[i]}"
    if ! kill -0 "$pid" 2>/dev/null; then
      role=classic-host; [[ "$i" == 0 ]] || role=classic-guest
      status=0; wait "$pid" || status=$?
      printf 'INCONCLUSIVE: %s emulator exited during boot (status %d)\n' "$role" "$status"
      python3 boot-diagnostic.py "$lab/$role.log"
      exit 1
    fi
  done
  if [[ "$(timeout 4 "$adb" -s emulator-5558 shell getprop sys.boot_completed 2>/dev/null || true)" == 1 &&
        "$(timeout 4 "$adb" -s emulator-5560 shell getprop sys.boot_completed 2>/dev/null || true)" == 1 ]]; then break; fi
  sleep 2
done
for port in 5558 5560; do
  serial="emulator-$port"
  [[ "$(timeout 8 "$adb" -s "$serial" shell getprop ro.kernel.qemu)" == 1 &&
     "$(timeout 8 "$adb" -s "$serial" shell getprop sys.boot_completed)" == 1 &&
     "$(timeout 8 "$adb" -s "$serial" shell getprop ro.build.version.sdk)" == 35 ]] ||
    { echo 'INCONCLUSIVE: expected booted official API 35 emulator'; exit 1; }
done
for port in 5558 5560; do
  serial="emulator-$port"
  timeout 8 "$adb" -s "$serial" shell svc wifi disable
  timeout 8 "$adb" -s "$serial" shell svc data disable
  features="$(timeout 10 "$adb" -s "$serial" shell pm list features)"
  grep -Fx 'feature:android.hardware.bluetooth' <<<"$features" >/dev/null ||
    { echo "INCONCLUSIVE $serial: OS does not declare Classic"; exit 1; }
  timeout 60 "$adb" -s "$serial" install --no-streaming "$lab/apk/ClassicLab.apk"
  timeout 25 "$adb" -s "$serial" shell am start -W -n app.gbamaker.bluetoothlab/.ClassicProbe >/dev/null
  pid="$(timeout 6 "$adb" -s "$serial" shell pidof app.gbamaker.bluetoothlab)"
  [[ "$pid" =~ ^[0-9]+$ ]] || { echo "INCONCLUSIVE $serial: diagnostic process absent"; exit 1; }
  logs="$(timeout 8 "$adb" -s "$serial" logcat -d --pid="$pid" -s MakerClassicLab:I)"
  grep -Eq 'MakerClassicLab:[[:space:]]+CLASSIC_ADAPTER_PRESENT[[:space:]]*$' <<<"$logs" ||
    { echo "INCONCLUSIVE $serial: app did not attest a Classic adapter"; exit 1; }
  echo "PASS $serial: OS Classic feature and application adapter present"
done
[[ -x "$netsim" ]] || { echo 'INCONCLUSIVE: no netsim inventory client available; adapter evidence alone is not topology'; exit 1; }
timeout 12 "$netsim" version ||
  { echo 'INCONCLUSIVE: netsim client/SDK daemon handshake failed; no topology claim'; exit 1; }
deadline=$((SECONDS+35))
topology_ok=0
while ((SECONDS<deadline)); do
  if timeout 8 "$netsim" -v devices >"$lab/devices.txt" 2>"$lab/netsim.err" &&
     python3 topology.py <"$lab/devices.txt" >"$lab/topology.txt" 2>"$lab/topology.err"; then
    cat "$lab/topology.txt"; topology_ok=1; break
  fi
  sleep 2
done
if (( ! topology_ok )); then
  # Do not print unfiltered daemon output (may contain addresses/paths).
  if [[ -s "$lab/topology.err" ]]; then cat "$lab/topology.err"; fi
  echo 'INCONCLUSIVE: one daemon did not report both exact Classic AVDs'; exit 1
fi
echo 'PASS topology and Classic adapter preflight (tier 1)'
if [[ "${MAKER_BT_PERMISSION_PAIR:-0}" == 1 ]]; then
  args=()
  [[ "${MAKER_BT_SECURE_RFCOMM:-0}" != 1 ]] || args+=(--secure-rfcomm)
  python3 permission-pair.py "$adb" "${args[@]}"
else
  echo 'No permission grants, inquiry, pairing or RFCOMM exercised'
fi


if [[ "${MAKER_BT_GENERATED_CI:-0}" == 1 ]]; then
  [[ "${MAKER_BT_PERMISSION_PAIR:-0}" == 1 ]] || exit 64
  mkdir "$lab/generated-run"
  python3 ../link-serial-only/sdk-link-classic-generated.py "$adb" "$lab/generated" "$lab/generated-run"
fi


if [[ "${MAKER_BT_CLIPBOARD_CI:-0}" == 1 ]]; then
  [[ "${MAKER_BT_PERMISSION_PAIR:-0}" == 1 ]] || exit 64
  mkdir "$lab/clipboard-run"
  python3 ../link-serial-only/sdk-link-classic-clipboard.py "$adb" \
    "$lab/v201" "$lab/v202" "$lab/relay/classic-clipboard-relay.apk" "$lab/clipboard-run"
fi
