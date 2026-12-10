#!/usr/bin/env bash
set -euo pipefail
base="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
javac --release 8 -d "$work" \
    "$base/shared/src/main/java/com/gba2apk/coop/CoopProfile.java" \
    "$base/maker/src/main/java/app/gbamaker/maker/BpsPatch.java" \
    "$base/tests/shared/com/gba2apk/coop/CoopProfileTest.java"
java -XX:-UsePerfData -cp "$work" com.gba2apk.coop.CoopProfileTest "$work"
