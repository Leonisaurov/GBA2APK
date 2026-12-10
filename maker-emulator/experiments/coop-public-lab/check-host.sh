#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
root=../..
profile="${1:-$root/shared/src/main/java/com/gba2apk/coop/CoopProfile.java}"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
python3 -B fixtures.py --self-test
python3 -B fixtures.py --fixtures "$work/input"
"${JAVAC:-javac}" --release 8 -d "$work/classes" FixtureContract.java \
    "$root/maker/src/main/java/app/gbamaker/maker/BpsPatch.java" "$profile"
"${JAVA:-java}" -cp "$work/classes" FixtureContract "$work/input"
