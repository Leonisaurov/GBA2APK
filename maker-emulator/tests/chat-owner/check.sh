#!/bin/sh
set -eu
cd "$(dirname "$0")"
f=../../player/src/main/java/com/gitsnup/mgbaandroid
w=$(mktemp -d)
trap 'rm -rf "$w"' EXIT
"${JAVA_HOME:+$JAVA_HOME/bin/}javac" --release 8 -d "$w" \
  ../../shared/src/main/java/com/gba2apk/coop/CoopProfile.java \
  "$f/DirectCoopConsent.java" "$f/DirectCoopNative.java" "$f/DirectCoopChat.java" \
  "$f/DirectChatPolicy.java" "$f/DirectCoopOwner.java" "$f/DirectCoopKeyboardLease.java" ChatOwnerTest.java KeyboardOwnerTest.java
"${JAVA_HOME:+$JAVA_HOME/bin/}java" -XX:-UsePerfData -cp "$w" com.gitsnup.mgbaandroid.ChatOwnerTest
