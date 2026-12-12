#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
[[ $# == 2 && $1 == emulator-* && -f $2 ]] || exit 64
: "${ANDROID_SDK35_BUILD_TOOLS:?}"
a=("${ADB:-adb}" -s "$1")
[[ $("${a[@]}" shell getprop ro.kernel.qemu | tr -d '\r') == 1 &&
   $("${a[@]}" shell getprop ro.build.version.sdk | tr -d '\r') == 35 ]] || exit 65
abi_fixed=app.gbamaker.exactcheatprovenancelab
p="$("$ANDROID_SDK35_BUILD_TOOLS/aapt2" dump badging "$2")"
grep -Fq "package: name='$abi_fixed'" <<<"$p"
! grep -Eq "^uses-permission: name='android.permission.INTERNET'" <<<"$p"
if "${a[@]}" shell pm path "$abi_fixed" | grep -q '^package:'; then exit 67; fi
umask 077
tmp="$(mktemp -d)"
installed=0
cleanup(){
    if ((installed)); then timeout -k 5 20 "${a[@]}" uninstall "$abi_fixed" >/dev/null 2>&1 || true; fi
    rm -rf -- "$tmp"
}
trap cleanup EXIT
"${a[@]}" install "$2"
installed=1
# Keep both streams visible and record ADB/tee status separately from the
# instrumentation's own status; an ADB timeout must never be mistaken for PASS.
if timeout -k 10 210 "${a[@]}" shell am instrument -w -r \
    "$abi_fixed/com.gitsnup.mgbaandroid.CheatProvenanceProbe" 2>&1 |
    tee "$tmp/receipt"; then
    statuses=("${PIPESTATUS[@]}")
else
    statuses=("${PIPESTATUS[@]}")
fi
printf 'Maker chooser instrumentation: adb=%s receipt=%s bytes=%s\n' \
    "${statuses[0]}" "${statuses[1]}" "$(wc -c < "$tmp/receipt")" >&2
if [[ ${statuses[0]} != 0 || ${statuses[1]} != 0 ]] ||
    ! grep -Fxq "INSTRUMENTATION_RESULT: maker_cheat_provenance=MAKER_CHEAT_PROVENANCE_EXACT_AOSP_OK" "$tmp/receipt" ||
    [[ "$(grep -c '^INSTRUMENTATION_CODE:' "$tmp/receipt")" != 1 ]] ||
    ! grep -Fxq "INSTRUMENTATION_CODE: -1" "$tmp/receipt"; then
    timeout -k 5 15 "${a[@]}" shell dumpsys activity instrumentation >&2 || true
    exit 1
fi
