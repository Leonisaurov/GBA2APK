#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
"${JAVAC_CMD:-javac}" -d "$tmp" "$here"/RetainedOwnerEpoch{,Probe}.java
"${JAVA_CMD:-java}" -cp "$tmp" RetainedOwnerEpochProbe
