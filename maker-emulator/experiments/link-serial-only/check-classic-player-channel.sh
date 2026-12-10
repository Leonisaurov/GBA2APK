#!/usr/bin/env bash
# Reuse the corresponding Bluetooth lab's transport acceptance suite.
set -euo pipefail
cd "$(dirname "$0")"
: "${CLASSIC_TRANSPORT_LAB:?Absolute checkout at 71de5f4 or compatible}"
root=../..
lab="$CLASSIC_TRANSPORT_LAB/maker-emulator/experiments"
base="$lab/link-bluetooth-classic/tls-link"
live="$root/player/src/main/java/com/gitsnup/mgbaandroid"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
# Run the exact generated Player versions of the two transport classes.
cp "$live"/Classic{TlsStream,AsyncChannel}.java "$work/"
for file in "$base"/Classic{AsyncChannelTest,AsyncTranscript,SerialTranscript,SerialTranscriptTest}.java \
            "$lab/link-serial-only/stream-tls/StreamTlsLabTest.java"; do
    name="$(basename "$file")"
    sed -e 's/\bStreamTlsLab\b/ClassicTlsStream/g' "$file" > "$work/$name"
done
"${KEYTOOL:-keytool}" -genkeypair -keyalg EC -groupname secp256r1 -alias probe -dname CN=EphemeralClassicPlayerChannel \
    -validity 1 -storetype PKCS12 -keystore "$work/probe.p12" -storepass lab-only-transcript >/dev/null 2>&1
"${JAVAC:-javac}" --release 8 -d "$work" "$work"/*.java "$live"/DirectLink{Owner,Native}.java "$live"/DirectLan{Tls,Wire}.java
timeout 35 "${JAVA:-java}" -cp "$work" com.gitsnup.mgbaandroid.ClassicSerialTranscriptTest "$work/probe.p12"
