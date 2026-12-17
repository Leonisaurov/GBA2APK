#!/usr/bin/env bash
# On-demand local/CI lab only. Two fresh KVM AVDs, no uploads or network relay.
set -euo pipefail
cd "$(dirname "$0")"
[[ ${MAKER_LINK_DUAL_QA:-} == 1 && $# == 1 ]] || {
    echo 'Usage: MAKER_LINK_DUAL_QA=1 run-sdk-link-dual-kvm.sh /private/materials' >&2; exit 64; }
: "${ANDROID_SDK_ROOT:?}"
export ANDROID_SDK_ROOT="$(realpath "$ANDROID_SDK_ROOT")" ANDROID_HOME="$(realpath "$ANDROID_SDK_ROOT")"
mat="$(realpath "$1")"
[[ -c /dev/kvm && -r /dev/kvm && -w /dev/kvm ]] || {
    echo 'KVM preflight: inaccessible /dev/kvm; no dual AVD started' >&2; exit 78; }
emu="$ANDROID_SDK_ROOT/emulator/emulator"
adb="$ANDROID_SDK_ROOT/platform-tools/adb"
avd="$(realpath "$ANDROID_SDK_ROOT/cmdline-tools/latest/bin/avdmanager")"
api=35
image_tag="${MAKER_LINK_DUAL_IMAGE_TAG:-google_apis}"
case "$image_tag" in google_apis|default) ;; *) echo 'Unsupported Android35 lab image tag' >&2; exit 64 ;; esac
focus_only="${MAKER_LINK_DUAL_FOCUS_ONLY:-0}"
case "$focus_only" in 0|1) ;; *) echo 'Invalid focus-only switch' >&2; exit 64 ;; esac
unlink="${MAKER_LINK_DUAL_UNLINK:-0}"
case "$unlink" in 0|1) ;; *) echo 'Invalid unlink switch' >&2; exit 64 ;; esac
if [[ "$unlink" == 1 && "$image_tag" != default ]]; then
    echo 'AOSP unlink requires the standard AOSP image selector' >&2; exit 64
fi
post_unlink="${MAKER_LINK_DUAL_POST_UNLINK:-0}"
case "$post_unlink" in 0|1) ;; *) echo 'Invalid post-unlink switch' >&2; exit 64 ;; esac
if [[ "$post_unlink" == 1 && ("$image_tag" != default || "$unlink" != 1 ||
    "${MAKER_LINK_DUAL_REVERSED_UNLINK:-0}" == 1 || "${MAKER_LINK_DUAL_LIFECYCLE:-0}" == 1) ]]; then
    echo 'Post-unlink repair requires the exact separate AOSP disconnect topology' >&2; exit 64
fi
if [[ "$focus_only" == 1 && ("$unlink" == 1 || "${MAKER_LINK_DUAL_REVERSED_UNLINK:-0}" == 1 || "${MAKER_LINK_DUAL_LIFECYCLE:-0}" == 1) ]]; then
    echo 'Focus-only does not prove lifecycle or unlink' >&2; exit 64
fi
if [[ "$image_tag" == default ]]; then
    python3 -B check-aosp-presence-ready.py --sdk "$ANDROID_SDK_ROOT"
fi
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
echo "PASS dual_boot: two disposable Android API $api AVDs, image=$image_tag emulator $version"
host_idx=0 guest_idx=1
more=()
if [[ "$image_tag" == default ]]; then more+=(--aosp-standard); fi
if [[ "$focus_only" == 1 ]]; then more+=(--focus-only); fi
if [[ "$unlink" == 1 ]]; then
    more+=(--verify-disconnect)
    echo 'INFO AOSP standard host/guest assignments; validating real guest disconnect after two rounds'
fi
if [[ ${MAKER_LINK_DUAL_REVERSED_UNLINK:-} == 1 ]]; then
    host_idx=1 guest_idx=0
    more+=(--verify-disconnect)
    echo 'INFO reversed host/guest AVD assignments; checking real menu disconnect after two rounds'
fi
max_seconds=570
if [[ "$image_tag" == default ]]; then max_seconds=680; fi
if [[ "$post_unlink" == 1 ]]; then
    more+=(--verify-post-unlink)
    max_seconds=850
    echo 'INFO opt-in AOSP Link repair after explicit guest disconnect; no second serial exchange claimed'
fi
if [[ ${MAKER_LINK_DUAL_LIFECYCLE:-} == 1 ]]; then
    more+=(--verify-lifecycle)
    max_seconds=850
    echo 'INFO opt-in lifecycle checks: guest rejection, host cancel, pause, new invitation, saves'
fi
timeout "$max_seconds" python3 -B sdk-link-dual.py --adb "$adb" --host-serial "${serial[host_idx]}" \
    --guest-serial "${serial[guest_idx]}" --materials "$mat" --private "$tmp" "${more[@]}"
