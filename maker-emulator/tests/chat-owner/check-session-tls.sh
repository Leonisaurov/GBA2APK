#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${j}java" sun.security.tools.keytool.Main -genkeypair -keyalg EC -groupname secp256r1 \
  -dname CN=localhost -validity 1 -alias localhost -storetype PKCS12 \
  -keystore "$tmp/key.p12" -storepass localhost-test >/dev/null 2>&1
# Only the host fixture provides this JNI feature-availability bit.
# No native guest method is called; all sockets, TLS validation and framing are production code.
printf '%s\n' 'unsigned char Java_com_gitsnup_mgbaandroid_DirectCoopNative_enabled(void* e,void* c){(void)e;(void)c;return 1;}' >"$tmp/available.c"
"${CC:-cc}" -shared -fPIC -Wall -Wextra -Werror "$tmp/available.c" -o "$tmp/available.so"
f=../../player/src/main/java/com/gitsnup/mgbaandroid
"${j}javac" --release 8 -d "$tmp/classes" \
  ../../shared/src/main/java/com/gba2apk/coop/CoopProfile.java \
  "$f"/{DirectCoopNative,DirectCoopLanTls,DirectCoopSession,DirectCoopOwner,DirectCoopConsent,DirectCoopChat,DirectCoopKeyboardLease,DirectChatPolicy,CoopChatFraming}.java \
  ChatOwnerTest.java KeyboardOwnerTest.java SessionConsentTlsTest.java
"${j}java" -Xcheck:jni -cp "$tmp/classes" com.gitsnup.mgbaandroid.SessionConsentTlsTest "$tmp/key.p12" "$tmp/available.so"
