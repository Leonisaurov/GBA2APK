#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
m='INSTRUMENTATION_RESULT: link_bt_permission_handoff=LINK_BT_PERMISSION_HANDOFF_OK'
c='INSTRUMENTATION_CODE: -1'
printf '%s\r\n' "$m" "$c" > "$tmp/valid"
bash receipt.sh "$tmp/valid" > "$tmp/actual"
printf '%s\n' "$m" "$c" > "$tmp/expected"
cmp "$tmp/expected" "$tmp/actual"
for i in missing-marker missing-code bad-code status duplicate-marker duplicate-code error-result; do
    case "$i" in
      missing-marker) printf '%s\n' "$c";;
      missing-code) printf '%s\n' "$m";;
      bad-code) printf '%s\n' "$m" 'INSTRUMENTATION_CODE: 0';;
      status) printf '%s\n' "${m/RESULT/STATUS}" "$c";;
      duplicate-marker) printf '%s\n' "$m" "$m" "$c";;
      duplicate-code) printf '%s\n' "$m" "$c" "$c";;
      error-result) printf '%s\n' "$m" "$c" 'INSTRUMENTATION_RESULT: link_bt_permission_error=true';;
    esac > "$tmp/invalid"
    if bash receipt.sh "$tmp/invalid" > "$tmp/actual"; then
        echo "incorrectly accepted $i" >&2;exit 1
    fi
    test ! -s "$tmp/actual"
done
echo 'PASS Bluetooth permission receipt parser: literal success and seven rejected controls'
