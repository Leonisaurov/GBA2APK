#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
[[ $# == 2 && $1 == emulator-* && -f $2 ]] || exit 64
: "${ANDROID_SDK35_BUILD_TOOLS:?}"
a=("${ADB:-adb}" -s "$1")
[[ $("${a[@]}" shell getprop ro.kernel.qemu | tr -d '\r') == 1 &&
   $("${a[@]}" shell getprop ro.build.version.sdk | tr -d '\r') == 35 ]] || exit 65
abi_fixed=app.gbamaker.bluetoothpermissionlab
p="$("$ANDROID_SDK35_BUILD_TOOLS/aapt2" dump badging "$2")"
grep -Fq "package: name='$abi_fixed'" <<<"$p"
! grep -Eq "^native-code:|^uses-permission: name='android.permission.INTERNET'" <<<"$p"
if "${a[@]}" shell pm path "$abi_fixed" | grep -q '^package:'; then exit 67; fi
umask 077
tmp="$(mktemp -d)"
installed=0
cleanup(){
    if ((installed)); then "${a[@]}" uninstall "$abi_fixed" >/dev/null 2>&1 || true; fi
    rm -rf -- "$tmp"
}
trap cleanup EXIT
"${a[@]}" install "$2"
installed=1
if ! timeout 230 "${a[@]}" shell am instrument -w -r \
    "$abi_fixed/com.gitsnup.mgbaandroid.BluetoothPermissionHandoffProbe" > "$tmp/receipt" ||
    ! bash receipt.sh "$tmp/receipt"; then
    tail -n 25 "$tmp/receipt" >&2
    timeout 12 "${a[@]}" logcat -d -s MakerBtPermission:V PermissionsActivity:V GrantPermissionsActivity:V ActivityTaskManager:I PackageManager:W '*:S' >&2 || true
    timeout 12 "${a[@]}" logcat -b events -d -s wm_create_activity wm_resume_activity wm_on_create_called wm_on_start_called wm_on_resume_called wm_activity_launch_time wm_finish_activity '*:S' |
        grep -E 'bluetoothpermissionlab|[Pp]ermissioncontroller|[Pp]ackageinstaller|GrantPermissionsActivity' | tail -n 45 >&2 || true
    timeout 12 "${a[@]}" shell dumpsys package "$abi_fixed" |
        grep -F 'android.permission.BLUETOOTH_CONNECT' >&2 || true
    exit 1
fi
timeout 12 "${a[@]}" logcat -d -s MakerBtPermission:I '*:S' >&2 || true
