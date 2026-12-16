#!/usr/bin/env bash
# Exact Android Emulator KVM probe; do not confuse printed status with exit success.
set -euo pipefail
[[ $# = 1 && -x "$1" ]]
if report=$(LC_ALL=C timeout 10 "$1" -accel-check 2>&1) &&
    grep -Exq 'KVM([[:space:]]+\(version [0-9]+\))?[[:space:]]+is[[:space:]]+(installed and[[:space:]]+)?usable[.]?' <<<"$report"; then
    exit 0
fi
echo 'Maker candidate runtime requires usable KVM; refusing software Android fallback.' >&2
printf '%s\n' "$report" | tail -10 >&2
exit 21
