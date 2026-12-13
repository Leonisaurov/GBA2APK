#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
src=../../src/main/java/com/gitsnup/mgbaandroid
"${JAVAC:-javac}" --release 8 -d "$work" "$src"/LanPresence.java LanPresenceSelectionTest.java
"${JAVA:-java}" -cp "$work" com.gitsnup.mgbaandroid.LanPresenceSelectionTest
