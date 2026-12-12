#!/usr/bin/env bash
# Tests runner commands and strict decoding of synthetic am output, no AVD.
set -euo pipefail
cd "$(dirname "$0")"
tmp="$(mktemp -d)"; trap 'rm -rf -- "$tmp"' EXIT
touch "$tmp/lab.apk"
cat > "$tmp/aapt2" <<'BASH'
#!/usr/bin/env bash
[[ $1 == dump && $2 == badging ]] || exit 5
echo "package: name='app.gbamaker.recoverylifecyclelab' versionCode='33' versionName='fixture'"
BASH
cat > "$tmp/adb" <<'BASH'
#!/usr/bin/env bash
set -eu
[[ $1 == -s && $2 == emulator-5554 ]] || exit 6
shift 2
case "$*" in
  'shell getprop ro.kernel.qemu') echo 1 ;;
  'shell getprop ro.build.version.sdk') echo 35 ;;
  'shell pm path app.gbamaker.recoverylifecyclelab') exit 1 ;;
  'logcat -d -b main -t 180 -s MakerRecoveryLifecycle:V *:S') echo breadcrumb-for-failure ;;
  'logcat -d -b crash -t 200 -v brief') echo 'Process: app.gbamaker.recoverylifecyclelab' ;;
  install*) [[ -f $2 ]] ;;
  'uninstall app.gbamaker.recoverylifecyclelab') echo removed >> "$LAB_CLEANUP" ;;
  'shell am instrument -w -r app.gbamaker.recoverylifecyclelab/com.gitsnup.mgbaandroid.RecoveryLifecycleProbe')
    case "$LAB_RECEIPT_CASE" in
      instrument_crash) printf '%s\n' 'INSTRUMENTATION_RESULT: shortMsg=Process crashed.' 'INSTRUMENTATION_CODE: 0'; exit 0 ;;
      adb_failure) exit 2 ;;
      pretty) printf '\nRECOVERY_PLAYER_LIFECYCLE_OK\n\n'; exit 0 ;;
      fake_status) echo 'INSTRUMENTATION_STATUS: recovery_lifecycle=RECOVERY_PLAYER_LIFECYCLE_OK' ;;
      missing_marker) echo 'INSTRUMENTATION_RESULT: stream=some result' ;;
      duplicate_marker) printf '%s\n' 'INSTRUMENTATION_RESULT: recovery_lifecycle=old' 'INSTRUMENTATION_RESULT: recovery_lifecycle=RECOVERY_PLAYER_LIFECYCLE_OK' ;;
      *) printf 'INSTRUMENTATION_RESULT: recovery_lifecycle=RECOVERY_PLAYER_LIFECYCLE_OK\r\n' ;;
    esac
    if [[ $LAB_RECEIPT_CASE != missing_replacement ]]; then printf 'INSTRUMENTATION_RESULT: link_replacement=LINK_ACTIVITY_REPLACEMENT_FIFO_OK\r\n'; fi
    if [[ $LAB_RECEIPT_CASE == duplicate_replacement ]]; then echo 'INSTRUMENTATION_RESULT: link_replacement=old'; fi
    if [[ $LAB_RECEIPT_CASE != missing_scoped_stop ]]; then printf 'INSTRUMENTATION_RESULT: link_scoped_stop=LINK_ACTIVITY_ACTIVE_SCOPED_STOP_OK\r\n'; fi
    if [[ $LAB_RECEIPT_CASE == duplicate_scoped_stop ]]; then echo 'INSTRUMENTATION_RESULT: link_scoped_stop=old'; fi
    if [[ $LAB_RECEIPT_CASE != missing_active_eof ]]; then printf 'INSTRUMENTATION_RESULT: link_active_eof=LINK_ACTIVITY_ACTIVE_EOF_SOLO_OK\r\n'; fi
    if [[ $LAB_RECEIPT_CASE == duplicate_active_eof ]]; then echo 'INSTRUMENTATION_RESULT: link_active_eof=old'; fi
    if [[ $LAB_RECEIPT_CASE != missing_late_inbox ]]; then printf 'INSTRUMENTATION_RESULT: link_eof_late_inbox=LINK_ACTIVITY_EOF_LATE_INBOX_OK\r\n'; fi
    if [[ $LAB_RECEIPT_CASE == duplicate_late_inbox ]]; then echo 'INSTRUMENTATION_RESULT: link_eof_late_inbox=old'; fi
    if [[ $LAB_RECEIPT_CASE != missing_home_admission ]]; then printf 'INSTRUMENTATION_RESULT: link_home_fresh_admission=LINK_ACTIVITY_HOME_FRESH_ADMISSION_OK\r\n'; fi
    if [[ $LAB_RECEIPT_CASE == duplicate_home_admission ]]; then echo 'INSTRUMENTATION_RESULT: link_home_fresh_admission=old'; fi
    if [[ $LAB_RECEIPT_CASE != missing_stale_cancel ]]; then printf 'INSTRUMENTATION_RESULT: link_stale_lan_cancel=LINK_ACTIVITY_STALE_LAN_CANCEL_OK\r\n'; fi
    if [[ $LAB_RECEIPT_CASE == duplicate_stale_cancel ]]; then echo 'INSTRUMENTATION_RESULT: link_stale_lan_cancel=old'; fi
    if [[ $LAB_RECEIPT_CASE == duplicate_code ]]; then echo 'INSTRUMENTATION_CODE: 0'; fi
    if [[ $LAB_RECEIPT_CASE == missing_code ]]; then exit 0; fi
    if [[ $LAB_RECEIPT_CASE == bad_code ]]; then echo 'INSTRUMENTATION_CODE: 0'; else printf 'INSTRUMENTATION_CODE: -1\r\n'; fi
    ;;
  *) exit 6 ;;
esac
BASH
chmod 700 "$tmp/adb" "$tmp/aapt2"
export ADB="$tmp/adb" ANDROID_SDK35_BUILD_TOOLS="$tmp" LAB_CLEANUP="$tmp/cleanup"
for scenario in valid pretty fake_status duplicate_marker duplicate_code missing_marker missing_code bad_code missing_replacement duplicate_replacement instrument_crash adb_failure missing_scoped_stop duplicate_scoped_stop missing_active_eof duplicate_active_eof missing_late_inbox duplicate_late_inbox missing_home_admission duplicate_home_admission missing_stale_cancel duplicate_stale_cancel; do
  export LAB_RECEIPT_CASE="$scenario"
  rm -f "$LAB_CLEANUP"
  if bash run-activity-lifecycle-avd.sh emulator-5554 "$tmp/lab.apk" >"$tmp/output" 2>&1; then
    ! grep -Fq 'breadcrumb-for-failure' "$tmp/output"
    [[ $scenario == valid ]] || { echo "Accepted bad result: $scenario" >&2; exit 1; }
    grep -Fxq 'INSTRUMENTATION_RESULT: link_replacement=LINK_ACTIVITY_REPLACEMENT_FIFO_OK' "$tmp/output"
    grep -Fxq 'INSTRUMENTATION_RESULT: link_scoped_stop=LINK_ACTIVITY_ACTIVE_SCOPED_STOP_OK' "$tmp/output"
    grep -Fxq 'INSTRUMENTATION_RESULT: link_active_eof=LINK_ACTIVITY_ACTIVE_EOF_SOLO_OK' "$tmp/output"
    grep -Fxq 'INSTRUMENTATION_RESULT: link_eof_late_inbox=LINK_ACTIVITY_EOF_LATE_INBOX_OK' "$tmp/output"
    grep -Fxq 'INSTRUMENTATION_RESULT: link_home_fresh_admission=LINK_ACTIVITY_HOME_FRESH_ADMISSION_OK' "$tmp/output"
    grep -Fxq 'INSTRUMENTATION_RESULT: link_stale_lan_cancel=LINK_ACTIVITY_STALE_LAN_CANCEL_OK' "$tmp/output"
    grep -Fxq 'INSTRUMENTATION_CODE: -1' "$tmp/output"
  else
    [[ $scenario != valid ]] || { cat "$tmp/output" >&2; exit 1; }
    grep -Fxq 'breadcrumb-for-failure' "$tmp/output"
    grep -Fxq 'Process: app.gbamaker.recoverylifecyclelab' "$tmp/output"
  fi
  grep -Fxq 'removed' "$LAB_CLEANUP"
done
echo 'PASS lifecycle runner accepts raw success and rejects twenty-one failure cases with scoped diagnostics and cleanup'
