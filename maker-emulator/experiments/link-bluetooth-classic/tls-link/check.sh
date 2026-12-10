#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
stream=../../link-serial-only/stream-tls
lan=../../../player/src/main/java/com/gitsnup/mgbaandroid
"${KEYTOOL:-keytool}" -genkeypair -keyalg EC -groupname secp256r1 -alias probe -dname CN=EphemeralClassicSerialLab \
    -validity 1 -storetype PKCS12 -keystore "$work/probe.p12" -storepass lab-only-transcript >/dev/null 2>&1
"${JAVAC:-javac}" --release 8 -d "$work" "$stream"/StreamTlsLab{,Test}.java "$lan"/DirectLan{Tls,Wire}.java \
    "$lan"/DirectLink{Owner,Native}.java ClassicSerialTranscript{,Test}.java ClassicAsyncChannel{,Test}.java ClassicAsyncTranscript.java
timeout 35 "${JAVA:-java}" -cp "$work" com.gitsnup.mgbaandroid.ClassicSerialTranscriptTest "$work/probe.p12"
