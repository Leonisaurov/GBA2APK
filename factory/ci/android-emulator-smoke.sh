#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 ]] || { echo "usage: $0 SMOKE_WORK" >&2; exit 2; }
work=$(realpath -e -- "$1")
diag="$work/diag"
mkdir -p "$diag"
exec > >(tee "$diag/emulator-smoke.log") 2>&1
pixels="$(dirname -- "${BASH_SOURCE[0]}")/smoke-pixels.py"
digest=$(<"$work/fixture-id")
[[ "$digest" =~ ^[0-9a-f]{16}$ ]] || exit 2
package="com.gba2apk.install.g$digest"
component="$package/com.gba2apk.game.MainActivity"
adb_run() { timeout --kill-after=2s 8s adb -s emulator-5554 "$@"; }
on_exit() {
    local status=$?
    if (( status != 0 )); then
        set +e
        adb_run exec-out screencap -p > "$diag/failure.png"
        adb_run logcat -b crash -b main -d -t 300 > "$diag/logcat.log"
        adb_run shell dumpsys activity activities > "$diag/activities.log"
    fi
    exit "$status"
}
# Refuse to operate on a phone or an unrelated emulator.
adb_run emu avd name | tr -d '\r' | grep -Fx gba2apk-smoke
trap on_exit EXIT
adb_run shell getprop sys.boot_completed | tr -d '\r' | grep -Fx 1
adb_run shell input keyevent KEYCODE_WAKEUP
adb_run shell wm dismiss-keyguard
# A clean AVD displays a delayed, touch-blocking full-screen tutorial.
adb_run shell settings --user current put secure immersive_mode_confirmations confirmed
adb_run shell settings --user current get secure immersive_mode_confirmations | tr -d '\r' | grep -Fx confirmed
timeout --kill-after=3s 35s adb -s emulator-5554 install "$work/child.apk" | grep -Eq '^Success\r?$'
timeout --kill-after=3s 30s adb -s emulator-5554 shell am start -W -n "$component" | tee "$diag/launch.log"
grep -Eq '^Status: ok\r?$' "$diag/launch.log"
pid() { adb_run shell pidof -s "$package" | tr -d '\r\n'; }
initial_pid=$(pid)
[[ "$initial_pid" =~ ^[0-9]+$ ]]
foreground() {
    adb_run shell dumpsys activity activities |
        grep -E '(mResumedActivity|topResumedActivity)' |
        grep -F "$component" > /dev/null || return 1
    [[ "$(pid)" == "$initial_pid" ]]
}
wait_pixels() {
    local capture=$1 expected=$2
    shift 2
    for attempt in {1..10}; do
        foreground || return 1
        if adb_run exec-out screencap > "$work/$capture.rgba" &&
            python3 "$pixels" "$work/$capture.rgba" "$expected" "$@"; then
            return 0
        fi
        sleep 0.5
    done
    return 1
}
read -r width height base_x < <(wait_pixels before start)
printf 'Baseline rendered at x=%s\n' "$base_x"
adb_run exec-out screencap -p > "$diag/before.png"
# A loaded cold AVD may only sample one frame during a short touch.
hold_ms=1500
right_x=$(( width * 175 / 1000 )); right_y=$(( height * 296 / 500 ))
adb_run shell input swipe "$right_x" "$right_y" "$right_x" "$right_y" "$hold_ms"
read -r _ _ moved_x < <(wait_pixels after right "$base_x")
printf 'Right rendered at x=%s after %s ms hold\n' "$moved_x" "$hold_ms"
adb_run exec-out screencap -p > "$diag/after.png"
start_x=$(( width * 565 / 1000 )); start_y=$(( height * 457 / 500 ))
adb_run shell input swipe "$start_x" "$start_y" "$start_x" "$start_y" "$hold_ms"
read -r _ _ reset_x < <(wait_pixels reset start)
printf 'Start restored x=%s after %s ms hold\n' "$reset_x" "$hold_ms"
adb_run exec-out screencap -p > "$diag/reset.png"
sleep 2
foreground
printf 'PASS detached Android render + touch: PID %s, marker x=%s -> %s -> %s\n' \
    "$initial_pid" "$base_x" "$moved_x" "$reset_x"
