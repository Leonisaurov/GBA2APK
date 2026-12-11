#!/usr/bin/env bash
# Only a disposable AOSP emulator, never a connected physical device or released package.
set -euo pipefail
[[ $# == 2 && $1 == emulator-* && -f $2 ]] || { echo 'Use an explicit AOSP emulator serial and disposable lifecycle APK.' >&2; exit 64; }
: "${ANDROID_SDK35_BUILD_TOOLS:?Set the Android 35 build-tools directory}"
adb=("${ADB:-adb}" -s "$1")
apk="$2"
pkg=app.gbamaker.recoverylifecyclelab
[[ $("${adb[@]}" shell getprop ro.kernel.qemu | tr -d '\r') == 1 &&
   $("${adb[@]}" shell getprop ro.build.version.sdk | tr -d '\r') == 35 ]] || exit 65
umask 077
tmp="$(mktemp -d)"
installed=0
cleanup(){ if ((installed)); then "${adb[@]}" uninstall "$pkg" >/dev/null 2>&1 || true; fi; rm -rf "$tmp"; }
trap cleanup EXIT
"$ANDROID_SDK35_BUILD_TOOLS/aapt2" dump badging "$apk" >"$tmp/badging"
grep -Fq "package: name='$pkg'" "$tmp/badging"
"${adb[@]}" shell pm path "$pkg" > "$tmp/existing" 2>&1 || :
! grep -q '^package:' "$tmp/existing" || { echo 'Use a blank emulator; the lab package already exists.' >&2; exit 67; }
"${adb[@]}" install "$apk"
installed=1
if ! timeout 75 "${adb[@]}" shell am instrument -w "$pkg/com.gitsnup.mgbaandroid.RecoveryLifecycleProbe" >"$tmp/result"; then
  tail -n 20 "$tmp/result" >&2;exit 1
fi
tr -d '\r' <"$tmp/result" >"$tmp/normalized"
if ! grep -qx 'RECOVERY_PLAYER_LIFECYCLE_OK' "$tmp/normalized" ||
   ! grep -qx 'INSTRUMENTATION_CODE: -1' "$tmp/normalized"; then
  tail -n 20 "$tmp/normalized" >&2;exit 1
fi
echo 'PASS AOSP lifecycle: local decline, Wi-Fi opt-out, Home pause, and stale consent are fenced'
