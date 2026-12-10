#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
tmp="$(mktemp -d)";trap 'rm -rf "$tmp"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if [[ -z "${JNI_INCLUDE:-}" ]];then
  JNI_INCLUDE="$(dirname "$(dirname "$(readlink -f "$(command -v "${j}javac")")")")/include"
fi
"${CC:-cc}" -std=c11 -Wall -Wextra -Werror -shared -fPIC -pthread \
  -idirafter "$JNI_INCLUDE" -idirafter "$JNI_INCLUDE/linux" -Iplayer/native \
  tests/native-coop-chat/fixture.c -o "$tmp/libcoopfixture.so"
"${j}javac" --release 8 -d "$tmp/classes" \
  player/src/main/java/com/gitsnup/mgbaandroid/DirectCoopNative.java tests/native-coop-chat/NativeCoopChatProbe.java
"${j}java" -Xcheck:jni -cp "$tmp/classes" com.gitsnup.mgbaandroid.NativeCoopChatProbe "$tmp/libcoopfixture.so"
