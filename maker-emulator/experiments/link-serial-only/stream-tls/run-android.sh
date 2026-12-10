#!/usr/bin/env bash
set -euo pipefail
[[ ${MAKER_LINK_STREAM_TLS_QA:-} == 1 && $# == 2 && "$1" =~ ^emulator-[0-9]+$ && -f "$2" ]] || exit 64
serial="$1" apk="$2" app=app.gbamaker.linklabstreamtls
adb=("${ADB:-adb}" -s "$serial")
[[ "$(timeout 8 "${adb[@]}" shell getprop ro.kernel.qemu | tr -d '\r')" == 1 ]]
[[ "$(timeout 8 "${adb[@]}" shell getprop ro.build.version.sdk | tr -d '\r')" == 35 ]]
[[ "$(timeout 8 "${adb[@]}" shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]
[[ -z "$(timeout 8 "${adb[@]}" shell pm list packages "$app" | tr -d '\r')" ]] || exit 65
trap 'timeout 10 "${adb[@]}" uninstall "$app" >/dev/null || true' EXIT
timeout 35 "${adb[@]}" install -t --no-streaming "$apk"
result="$(timeout 100 "${adb[@]}" shell am instrument -w -r "$app/com.gitsnup.mgbaandroid.StreamTlsAndroidInstrumentation" | tr -d '\r')"
if ! grep -Fxq 'INSTRUMENTATION_RESULT: gba_link_stream_android=PASS' <<<"$result"; then
    grep -E '^INSTRUMENTATION_RESULT: (failure_stage|failure_class)=[A-Za-z0-9_.-]+$' <<<"$result" || true
    echo 'FAIL Android Link stream lab: exact instrumentation success absent' >&2
    exit 1
fi
grep -Fxq 'INSTRUMENTATION_CODE: -1' <<<"$result"
grep -Fxq 'INSTRUMENTATION_RESULT: socket_control=PASS(correct pin / wrong pin before approval)' <<<"$result"
grep -Fxq 'INSTRUMENTATION_RESULT: keystore_nonexportable_and_deleted=PASS' <<<"$result"
grep -Fxq 'INSTRUMENTATION_RESULT: engine_timeout=PASS' <<<"$result"
for proto in TLSv1.2 TLSv1.3; do
    for check in ACCEPT WRONG_PIN WRONG_TOKEN REJECT TRUNCATE; do
        grep -Fxq "INSTRUMENTATION_RESULT: engine_${proto}_${check}=PASS" <<<"$result"
    done
done
echo 'PASS Android 35 EC keystore, socket control and fragmented SSLEngine on both TLS versions'
