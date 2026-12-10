#!/usr/bin/env bash
# On-demand local/CI lab only. Two fresh KVM AVDs, no uploads or network relay.
set -euo pipefail
cd "$(dirname "$0")"
[[ ${MAKER_LINK_DUAL_QA:-} == 1 && $# == 1 ]] || {
    echo 'Usage: MAKER_LINK_DUAL_QA=1 run-sdk-link-dual-kvm.sh /private/materials' >&2; exit 64; }
presence="${MAKER_LINK_DUAL_PRESENCE:-0}"
lifecycle="${MAKER_LINK_DUAL_LIFECYCLE:-0}"
reversed="${MAKER_LINK_DUAL_REVERSED_UNLINK:-0}"
control="${MAKER_LINK_DUAL_PRELINK_CONTROL:-0}"
minimal="${MAKER_LINK_MINIMAL_PRESENCE_QA:-0}"
player_aosp="${MAKER_LINK_DUAL_PLAYER_AOSP:-0}"
case "$presence$lifecycle$reversed$control$minimal$player_aosp" in
    000000|000001|000010|000100|001000|010000|100000) ;;
    *) echo 'Select at most one explicit dual Link lab mode using 0 or 1' >&2; exit 64 ;;
esac
: "${ANDROID_SDK_ROOT:?}"
export ANDROID_SDK_ROOT="$(realpath "$ANDROID_SDK_ROOT")" ANDROID_HOME="$(realpath "$ANDROID_SDK_ROOT")"
mat="$(realpath "$1")"
[[ -c /dev/kvm && -r /dev/kvm && -w /dev/kvm ]] || {
    echo 'KVM preflight: inaccessible /dev/kvm; no dual AVD started' >&2; exit 78; }
emu="$ANDROID_SDK_ROOT/emulator/emulator"
adb="$ANDROID_SDK_ROOT/platform-tools/adb"
avd="$(realpath "$ANDROID_SDK_ROOT/cmdline-tools/latest/bin/avdmanager")"
api=35
image_tag="${MAKER_LINK_MINIMAL_PRESENCE_IMAGE:-google_apis}"
case "$image_tag" in
    google_apis)
        [[ $player_aosp == 0 ]] || { echo 'Player AOSP requires the standard AOSP image selector' >&2; exit 64; }
        ;;
    default)
        [[ "$minimal" == 1 || "$player_aosp" == 1 ]] || { echo 'Standard AOSP is allowed only for a scoped presence lab' >&2; exit 64; }
        python3 -B check-aosp-presence-ready.py --sdk "$ANDROID_SDK_ROOT"
        ;;
    *) echo 'Unsupported Android lab image tag' >&2; exit 64 ;;
esac
image="system-images;android-$api;$image_tag;x86_64"
aapt="$ANDROID_SDK_ROOT/build-tools/35.0.0/aapt2"
[[ "$avd" == "$ANDROID_SDK_ROOT/cmdline-tools/"*/bin/avdmanager &&
    -x "$avd" && -x "$emu" && -x "$adb" && -x "$aapt" &&
    -s "$ANDROID_SDK_ROOT/system-images/android-$api/$image_tag/x86_64/system.img" ]] || {
    echo 'Dual lab needs a physical isolated SDK cmdline-tools + Android 35 image' >&2; exit 78; }
version="$(bash ./sdk-link-wifi-version.sh "$ANDROID_SDK_ROOT/emulator/source.properties")"
echo "PASS dual_emulator_version: SDK Emulator $version advertises shared Wi-Fi"
if ! accel="$("$emu" -accel-check 2>&1)" ||
   ! grep -Eiq 'KVM.*(usable|installed)' <<<"$accel"; then
    echo 'FAIL dual_accel: emulator did not confirm KVM acceleration' >&2
    printf '%s\n' "$accel" | tail -8 >&2
    exit 78
fi
umask 077
tmp="$(mktemp -d "${RUNNER_TEMP:-/tmp}/maker-dual-link.XXXXXXXX")"
declare -a pids=()
declare -a serial=(emulator-5580 emulator-5582)
cleanup(){
    for i in "${!pids[@]}"; do
        timeout 5 "$adb" -s "${serial[i]}" emu kill >/dev/null 2>&1 || kill "${pids[i]}" 2>/dev/null || true
    done
    for pid in "${pids[@]}"; do wait "$pid" 2>/dev/null || true; done
    rm -rf -- "$tmp"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
if [[ $minimal == 1 ]]; then
    "$aapt" dump badging "$mat/presence-probe.apk" >"$tmp/probe-badging"
    grep -Eq "^package: name='app[.]gbamaker[.]linklabpresence'.*versionName='1[.]0-lab-only'" "$tmp/probe-badging"
    "$ANDROID_SDK_ROOT/build-tools/35.0.0/apksigner" verify "$mat/presence-probe.apk"
else
    for role in 0 1; do
        path="$mat/player"; [[ "$role" == 0 ]] && path="$mat/player-host"
        "$aapt" dump badging "$path/link-role$role-qa.apk" >"$tmp/apk-$role"
        grep -Eq "^package: name='app[.]gbamaker[.]game[.]g[0-9a-f]{16}'.* versionName='[0-9.]+-lab'" "$tmp/apk-$role" ||
            { echo 'Refusing any APK other than a -lab role fixture' >&2; exit 64; }
        grep -Fxq "targetSdkVersion:'34'" "$tmp/apk-$role" ||
            { echo 'Unexpected lab target SDK; no permission assumptions made' >&2; exit 64; }
        "$aapt" dump permissions "$path/link-role$role-qa.apk" >"$tmp/permissions-$role"
        for permission in INTERNET ACCESS_NETWORK_STATE; do
            grep -Eq "uses-permission: name='android[.]permission[.]$permission'$" "$tmp/permissions-$role" ||
                { echo "Missing required lab permission: $permission" >&2; exit 64; }
        done
    done
fi
unset ANDROID_SDK_HOME
export ANDROID_USER_HOME="$tmp/android-user" ANDROID_EMULATOR_HOME="$tmp/android-user"
export ANDROID_AVD_HOME="$tmp/avd"
mkdir "$ANDROID_USER_HOME" "$ANDROID_AVD_HOME"
# Both AVDs share one emulator/netsim home and network stack but distinct data/ports.
export ANDROID_EMULATOR_TMP_DIR="$tmp/emulator-tmp"
mkdir "$ANDROID_EMULATOR_TMP_DIR"
"$adb" start-server >/dev/null
if "$adb" devices | awk '$1 ~ /^emulator-/{found=1} END{exit(!found)}'; then
    echo 'Dual lab did not touch an already connected AVD' >&2; exit 78
fi
for i in 0 1; do
    name="maker-dual-$BASHPID-$i"
    if ! printf 'no\n' | "$avd" create avd -n "$name" -k "$image" >"$tmp/create-$i" 2>&1; then
        tail -15 "$tmp/create-$i"; exit 78
    fi
    port="${serial[i]#emulator-}"
    "$emu" -avd "$name" -port "$port" -accel on -no-window -no-snapshot -no-boot-anim -noaudio         -no-metrics -gpu swiftshader_indirect -memory 1536 -cores 2 -feature -Vulkan,WiFiPacketStream         >"$tmp/emulator-$i.log" 2>&1 &
    pids[i]=$!
done
end=$((SECONDS+230))
for i in 0 1; do
    until [[ "$(timeout 4 "$adb" -s "${serial[i]}" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" == 1 ]]; do
        if ((SECONDS>=end)) || ! kill -0 "${pids[i]}" 2>/dev/null; then
            echo "FAIL dual_boot: role $i did not boot within a shared KVM deadline"
            tail -18 "$tmp/emulator-$i.log"; exit 1
        fi
        sleep 2
    done
    actual_api="$(timeout 5 "$adb" -s "${serial[i]}" shell getprop ro.build.version.sdk | tr -d '\r')"
    [[ "$actual_api" == "$api" ]] || { echo "FAIL dual_boot: role $i did not boot the selected API $api"; exit 78; }
    "$adb" -s "${serial[i]}" shell wm size 400x720
    "$adb" -s "${serial[i]}" shell wm density 160
    if [[ "$image_tag" == google_apis ]]; then
        "$adb" -s "${serial[i]}" shell input keyevent 82
        "$adb" -s "${serial[i]}" shell wm dismiss-keyguard || true
    fi
done
echo "PASS dual_boot: two disposable Android API $api AVDs, emulator $version"
if [[ $minimal == 1 ]]; then
    app_extra=()
    if [[ "$image_tag" == default ]]; then app_extra+=(--aosp-standard); fi
    timeout 420 python3 -B sdk-link-minimal-presence.py --adb "$adb" --host-serial "${serial[0]}" \
        --guest-serial "${serial[1]}" --materials "$mat" --private "$tmp" "${app_extra[@]}"
    exit 0
fi
host_idx=0 guest_idx=1
more=()
if [[ $reversed == 1 ]]; then
    host_idx=1 guest_idx=0
    more+=(--verify-disconnect)
    echo 'INFO reversed host/guest AVD assignments; checking real menu disconnect after two rounds'
fi
max_seconds=570
if [[ $player_aosp == 1 ]]; then
    more+=(--verify-player-presence-aosp)
    max_seconds=900
    echo 'INFO full Player presence integration: standard AOSP preflight, real Player menus and no cable on approval'
fi
if [[ $control == 1 ]]; then
    more+=(--verify-prelink-control)
    max_seconds=425
    echo 'INFO prelink control: same fixture and runner, base Maker 0.1.26 without presence'
fi
if [[ $presence == 1 ]]; then
    more+=(--verify-presence)
    max_seconds=750
    echo 'INFO scoped Wi-Fi presence: consent, reject/accept, manual handoff and expiry'
fi
if [[ $lifecycle == 1 ]]; then
    more+=(--verify-lifecycle)
    max_seconds=850
    echo 'INFO opt-in lifecycle checks: guest rejection, host cancel, pause, new invitation, saves'
fi
timeout "$max_seconds" python3 -B sdk-link-dual.py --adb "$adb" --host-serial "${serial[host_idx]}" \
    --guest-serial "${serial[guest_idx]}" --materials "$mat" --private "$tmp" "${more[@]}"
