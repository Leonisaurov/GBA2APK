#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo 'usage: launch-factory-art.sh SMOKE_WORK' >&2;exit 2; }
work=$(realpath -e -- "$1")
package=com.gba2apk.factory
component="$package/.FactoryActivity"
serial=emulator-5554
adb_timeout() { local seconds=$1;shift; timeout --kill-after=3s "$seconds" adb -s "$serial" "$@"; }
adb_timeout 8s emu avd name | tr -d '\r' | grep -Fx gba2apk-smoke
adb_timeout 8s shell getprop sys.boot_completed | tr -d '\r' | grep -Fx 1
adb_timeout 8s shell input keyevent KEYCODE_WAKEUP
adb_timeout 8s shell wm dismiss-keyguard
adb_timeout 35s install "$work/factory.apk" | grep -Eq '^Success\r?$'
adb_timeout 30s shell am start -W -n "$component" | tr -d '\r' | grep -Fx 'Status: ok'
pid=$(adb_timeout 8s shell pidof -s "$package" | tr -d '\r\n')
[[ "$pid" =~ ^[0-9]+$ ]]
# Activity dumps may report the component in abbreviated or full form.
adb_timeout 8s shell dumpsys activity activities | tr -d '\r' |
  grep -E '(mResumedActivity|topResumedActivity)' |
  grep -E 'com\.gba2apk\.factory/((com\.gba2apk\.factory)?\.FactoryActivity)([[:space:]}]|$)'
test "$(adb_timeout 8s shell pidof -s "$package" | tr -d '\r\n')" = "$pid"
adb_timeout 8s shell am force-stop "$package"
echo 'PASS installed Factory and opened FactoryActivity on the expected emulator'
