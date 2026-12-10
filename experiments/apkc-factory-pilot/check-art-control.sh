#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd "$(dirname "$0")" && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
mkdir "$d/bin"
printf 'not an apk' >"$d/factory.apk"
export PATH="$d/bin:$PATH" MOCK_DIR="$d"
cat >"$d/bin/adb" <<'ADB'
#!/usr/bin/env bash
set -Eeuo pipefail
[[ "$1" == -s && "$2" == emulator-5554 ]] || exit 100
shift 2
printf '%s\n' "$*" >> "$MOCK_DIR/calls"
case "$*" in
   'emu avd name') echo "${MOCK_AVD:-gba2apk-smoke}";;
   'shell getprop sys.boot_completed') echo 1;;
   'shell input keyevent KEYCODE_WAKEUP'|'shell wm dismiss-keyguard'|'shell am force-stop com.gba2apk.factory') ;;
   'install '*) echo "Success";;
   'shell am start -W -n com.gba2apk.factory/.FactoryActivity')
       printf 'Status: %s\r\n' "${MOCK_STATUS:-ok}";;
   'shell pidof -s com.gba2apk.factory')
       if [[ -e "$MOCK_DIR/pid" && ${MOCK_RESTART:-no} == yes ]]; then echo 4243;else echo 4242;fi
       : >"$MOCK_DIR/pid";;
   'shell dumpsys activity activities')
       echo "topResumedActivity: ActivityRecord{abc u0 ${MOCK_COMPONENT:-com.gba2apk.factory/.FactoryActivity} t5}";;
   *) exit 100;;
esac
ADB
chmod +x "$d/bin/adb"
bash "$here/../../factory/ci/launch-factory-art.sh" "$d" >/dev/null
grep -Fx 'shell am force-stop com.gba2apk.factory' "$d/calls"
: >"$d/calls"
if MOCK_AVD=other bash "$here/../../factory/ci/launch-factory-art.sh" "$d" >/dev/null;then exit 1;fi
[[ $(wc -l <"$d/calls") == 1 ]]
for setting in MOCK_STATUS=timeout MOCK_COMPONENT=unrelated/.Activity MOCK_RESTART=yes;do
    rm -f "$d/pid"
    : >"$d/calls"
    if env "$setting" bash "$here/../../factory/ci/launch-factory-art.sh" "$d" >/dev/null;then exit 1;fi
    ! grep -q 'force-stop' "$d/calls"
done
echo 'PASS mock ADB control: correct launch; wrong AVD, failed launch, wrong foreground and PID restart denied'
