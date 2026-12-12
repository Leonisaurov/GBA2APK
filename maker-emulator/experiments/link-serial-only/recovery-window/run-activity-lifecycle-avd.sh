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
diagnose(){
  tail -n 20 "$1" >&2
  # This package is installed by this runner only on its blank disposable AVD.
  # Retain bounded lab breadcrumbs plus crash records matching that package.
  timeout 8 "${adb[@]}" logcat -d -b main -t 180 -s MakerRecoveryLifecycle:V '*:S' >&2 || :
  timeout 8 "${adb[@]}" logcat -d -b crash -t 200 -v brief >"$tmp/crash" 2>/dev/null || :
  if [[ -f "$tmp/crash" ]]; then
    grep -F -B 4 -A 36 -- "$pkg" "$tmp/crash" | tail -n 70 >&2 || :
  fi
}
if ! timeout 75 "${adb[@]}" shell am instrument -w -r "$pkg/com.gitsnup.mgbaandroid.RecoveryLifecycleProbe" >"$tmp/result"; then
  diagnose "$tmp/result";exit 1
fi
tr -d '\r' <"$tmp/result" >"$tmp/normalized"
# Pretty output (-w without -r) prints a supplied stream and suppresses the result code.
marker='INSTRUMENTATION_RESULT: recovery_lifecycle=RECOVERY_PLAYER_LIFECYCLE_OK'
replacement='INSTRUMENTATION_RESULT: link_replacement=LINK_ACTIVITY_REPLACEMENT_FIFO_OK'
scoped_stop='INSTRUMENTATION_RESULT: link_scoped_stop=LINK_ACTIVITY_ACTIVE_SCOPED_STOP_OK'
active_eof='INSTRUMENTATION_RESULT: link_active_eof=LINK_ACTIVITY_ACTIVE_EOF_SOLO_OK'
late_inbox='INSTRUMENTATION_RESULT: link_eof_late_inbox=LINK_ACTIVITY_EOF_LATE_INBOX_OK'
home_admission='INSTRUMENTATION_RESULT: link_home_fresh_admission=LINK_ACTIVITY_HOME_FRESH_ADMISSION_OK'
stale_cancel='INSTRUMENTATION_RESULT: link_stale_lan_cancel=LINK_ACTIVITY_STALE_LAN_CANCEL_OK'
code='INSTRUMENTATION_CODE: -1'
if [[ "$(grep -c '^INSTRUMENTATION_RESULT: recovery_lifecycle=' "$tmp/normalized")" != 1 ||
      "$(grep -c '^INSTRUMENTATION_RESULT: link_replacement=' "$tmp/normalized")" != 1 ||
      "$(grep -c '^INSTRUMENTATION_RESULT: link_scoped_stop=' "$tmp/normalized")" != 1 ||
      "$(grep -c '^INSTRUMENTATION_RESULT: link_active_eof=' "$tmp/normalized")" != 1 ||
      "$(grep -c '^INSTRUMENTATION_RESULT: link_eof_late_inbox=' "$tmp/normalized")" != 1 ||
      "$(grep -c '^INSTRUMENTATION_RESULT: link_home_fresh_admission=' "$tmp/normalized")" != 1 ||
      "$(grep -c '^INSTRUMENTATION_RESULT: link_stale_lan_cancel=' "$tmp/normalized")" != 1 ||
      "$(grep -c '^INSTRUMENTATION_CODE:' "$tmp/normalized")" != 1 ]] ||
   ! grep -Fxq "$marker" "$tmp/normalized" || ! grep -Fxq "$replacement" "$tmp/normalized" || ! grep -Fxq "$scoped_stop" "$tmp/normalized" || ! grep -Fxq "$active_eof" "$tmp/normalized" || ! grep -Fxq "$late_inbox" "$tmp/normalized" || ! grep -Fxq "$home_admission" "$tmp/normalized" || ! grep -Fxq "$stale_cancel" "$tmp/normalized" || ! grep -Fxq "$code" "$tmp/normalized"; then
  diagnose "$tmp/normalized";exit 1
fi
printf '%s\n' "$marker" "$replacement" "$scoped_stop" "$active_eof" "$late_inbox" "$home_admission" "$stale_cancel" "$code"
echo 'PASS AOSP lifecycle: local decline, Wi-Fi opt-out, Home pause, and stale consent are fenced'
