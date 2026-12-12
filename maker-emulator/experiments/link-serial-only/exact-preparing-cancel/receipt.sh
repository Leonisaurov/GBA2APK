#!/usr/bin/env bash
set -euo pipefail
[[ $# == 1 && -f $1 ]] || exit 64
m='INSTRUMENTATION_RESULT: link_exact_preparing_cancel=LINK_EXACT_PREPARING_CANCEL_OK'
c='INSTRUMENTATION_CODE: -1'
content="$(tr -d '\r' < "$1")"
[[ $(grep -c '^INSTRUMENTATION_RESULT:' <<<"$content") == 1 &&
   $(grep -c '^INSTRUMENTATION_CODE:' <<<"$content") == 1 ]]
grep -Fxq "$m" <<<"$content"
grep -Fxq "$c" <<<"$content"
printf '%s\n' "$m" "$c"
