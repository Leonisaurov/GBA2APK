#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
tmp="$(mktemp -d)"; trap 'rm -rf -- "$tmp"' EXIT
jdk="${JAVA_HOME:+$JAVA_HOME/bin/}"
java="${jdk}java"
keytool="${jdk}keytool"; [[ -x "$keytool" ]] || keytool=keytool
"$keytool" -genkeypair -keyalg RSA -keysize 2048 -alias test -dname CN=EphemeralMakerLinkTest \
    -validity 1 -storetype PKCS12 -keystore "$tmp/key.p12" -storepass lab-only-password >/dev/null 2>&1
src=../../src/main/java/com/gitsnup/mgbaandroid
"$java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$tmp" \
   "$src"/DirectLan{Tls,Wire,OptIn,Request,AdmissionReceipt,InvitationActions}.java "$src"/LanPresence.java "$src"/DirectCableAttempt.java DirectLanTest.java
"$java" -cp "$tmp" com.gitsnup.mgbaandroid.DirectLanTest "$tmp/key.p12"
