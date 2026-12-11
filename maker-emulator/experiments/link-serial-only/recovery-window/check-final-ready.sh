#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${MGBA_SOURCE:?}" "${MGBA_HOST:?}"
w="$(mktemp -d)";trap 'rm -rf "$w"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${CC:-cc}" -std=c11 -D_GNU_SOURCE -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -O2 \
  -Wall -Wextra -Werror -I"$MGBA_SOURCE/include" -I"$MGBA_HOST/include" \
  ../../../player/native/direct_link.c ../direct-cut-lab.c "$MGBA_HOST/libmgba.a" -lm -o "$w/native"
if ! "$w/native" --report-ready >"$w/results" 2>&1; then tail -60 "$w/results" >&2;exit 1;fi
grep '^PASS ' "$w/results"
"${j}javac" --release 8 -d "$w" SafeRecoveryWindow.java ReadyCutAdmissionTest.java
"${j}java" -cp "$w" com.gitsnup.mgbaandroid.ReadyCutAdmissionTest "$w/results"
