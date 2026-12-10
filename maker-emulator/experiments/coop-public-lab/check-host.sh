#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
root=../..
profile="${1:-$root/shared/src/main/java/com/gba2apk/coop/CoopProfile.java}"
abi="${COOP_FIXTURE_ABI:-4}"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
python3 -B fixtures.py --self-test --abi "$abi"
python3 -B fixtures.py --fixtures "$work/input" --abi "$abi"
"${JAVAC:-javac}" --release 8 -d "$work/classes" FixtureContract.java \
    "$root/maker/src/main/java/app/gbamaker/maker/BpsPatch.java" "$profile"
"${JAVA:-java}" -cp "$work/classes" FixtureContract "$work/input" "$abi"
