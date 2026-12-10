#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
"${KEYTOOL:-keytool}" -genkeypair -keyalg EC -groupname secp256r1 -alias probe -dname CN=EphemeralStreamTlsLab \
    -validity 1 -storetype PKCS12 -keystore "$work/probe.p12" -storepass lab-ephemeral-password >/dev/null 2>&1
"${JAVAC:-javac}" --release 8 -d "$work" StreamTlsLab.java StreamTlsLabTest.java
timeout 30 "${JAVA:-java}" -cp "$work" com.gitsnup.mgbaandroid.StreamTlsLabTest "$work/probe.p12"
