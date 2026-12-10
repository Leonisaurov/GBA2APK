#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
UPSTREAM="${1:?Usage: bash check.sh /path/to/pinned/link-upstream /path/to/cmake-build}"
BUILD="$(cd "${2:?Supply folder containing built mgba_libretro.so}" && pwd)"
FIXTURE="$UPSTREAM/tools/gba-link-test-rom/fixtures/gba-link-continuous.gba"
echo "c1fe01752d4f5863d6e3e1a9866b061aaadf2927ccc3df31ba9ecbf4bc68fe9d  $FIXTURE" | sha256sum --check
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
"${CC:-cc}" -std=c11 -O2 -Wall -Wextra -Werror -I"$UPSTREAM/src/platform/libretro" \
  frontend.c -L"$BUILD" -Wl,-rpath,"$BUILD" -l:mgba_libretro.so -o "$work/frontend"
"$work/frontend" "$FIXTURE"
"$work/frontend" "$FIXTURE" --different-rom
"$work/frontend" "$FIXTURE" --tcp
"$work/frontend" "$FIXTURE" --tcp --different-rom
"$work/frontend" "$FIXTURE" --tcp --reconnect-reset
"${JAVAC:-javac}" --release 8 -d "$work" java/*.java
"${JAVA:-java}" -cp "$work" app.gbamaker.linkexperiment.LinkPacketStreamTest
export MAKER_LINK_JAVA="${JAVA:-java}" MAKER_LINK_CLASSES="$work"
"$work/frontend" "$FIXTURE" --java-relay
"$work/frontend" "$FIXTURE" --java-relay --different-rom
