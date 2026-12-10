#!/usr/bin/env bash
# Read package metadata without launching the emulator version wrapper.
set -euo pipefail
[[ $# == 1 && -r "$1" ]] || {
    echo "FAIL dual_emulator_version: emulator/source.properties unavailable" >&2; exit 78; }
version="$(awk -F= '
  /^Pkg[.]Revision=/ {
    n++; v=$2; sub(/\r$/, "", v)
  }
  END { if (n==1 && v ~ /^[0-9]+[.][0-9]+[.][0-9]+([.][0-9]+)?$/) print v }
' "$1")"
if [[ -z "$version" ]]; then
    echo "FAIL dual_emulator_version: unknown package revision" >&2; exit 78
fi
if [[ "$(printf '%s\n' 36.5.0 "$version" | sort -V | sed -n '1p')" != 36.5.0 ]]; then
    echo "FAIL dual_emulator_version: Emulator $version lacks the required 36.5+ shared Wi-Fi; no forwarding fallback" >&2
    exit 78
fi
printf '%s\n' "$version"
