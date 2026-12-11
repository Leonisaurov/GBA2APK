#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
w="$(mktemp -d)";trap 'rm -rf "$w"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
src=../../../player/src/main/java/com/gitsnup/mgbaandroid
"${KEYTOOL:-keytool}" -genkeypair -keyalg RSA -keysize 2048 -alias test -dname CN=LinkReauthorizationHostFixture \
    -validity 1 -storetype PKCS12 -keystore "$w/cert.p12" -storepass lab-only-password >/dev/null 2>&1
sources=("$src/DirectLanTls.java" "$src/DirectLanWire.java" SafeRecoveryWindow.java ReauthorizationTlsHoldout.java)
if command -v "${j}javac" >/dev/null; then
    "${j}javac" --release 8 -d "$w" "${sources[@]}"
else
    "${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$w" "${sources[@]}"
fi
timeout 30 "${j}java" -ea -cp "$w" com.gitsnup.mgbaandroid.ReauthorizationTlsHoldout "$w/cert.p12"
