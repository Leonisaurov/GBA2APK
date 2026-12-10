#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
U="${1:?Supply pinned link-upstream source directory}"
B="$(cd "${2:?Supply build containing mgba_libretro.so}" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
python3 -I disclosure-rom.py "$U/tools/gba-link-test-rom/fixtures/gba-link-continuous.gba" "$work/private-fixture.gba"
"${CC:-cc}" -std=c11 -O2 -Wall -Wextra -Werror -I"$U/src/platform/libretro" \
    frontend.c -L"$B" -Wl,-rpath,"$B" -l:mgba_libretro.so -o "$work/frontend"
"${JAVAC:-javac}" --release 8 -d "$work" java/*.java
export MAKER_LINK_JAVA="${JAVA:-java}" MAKER_LINK_CLASSES="$work"
"$work/frontend" "$work/private-fixture.gba" --java-relay --disclosure
MAKER_LINK_EXPECT_MISMATCH=yes "$work/frontend" "$work/private-fixture.gba" --java-relay --disclosure --different-rom
