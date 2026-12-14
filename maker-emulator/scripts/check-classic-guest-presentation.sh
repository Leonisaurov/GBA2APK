#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
JAVA="${JAVA_BIN:-java}"
KEYTOOL="${KEYTOOL:-keytool}"
SDK="${1:-${ANDROID_JAR:-}}"
[[ -f "$SDK" ]] || { echo 'Android SDK android.jar required for the production adapter types' >&2; exit 1; }
P=player/src/main/java/com/gitsnup/mgbaandroid
"$KEYTOOL" -genkeypair -keyalg RSA -keysize 2048 -alias test -dname CN=EphemeralClassicGuestFixture \
  -validity 1 -storetype PKCS12 -keystore "$OUT/keys.p12" -storepass temporary-test >/dev/null 2>&1
"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$SDK" -d "$OUT" \
  "$P"/{ClassicInvitationDeadline,ClassicPermissionFence,ClassicPeerTls,ClassicTlsStream,ClassicAsyncChannel,DirectLanKeys,DirectLinkOwner,DirectLinkNative,DirectLanWire,DirectLanTls}.java \
  tests/app/com/gitsnup/mgbaandroid/ClassicGuestPresentationTest.java
"$JAVA" -cp "$OUT:$SDK" com.gitsnup.mgbaandroid.ClassicGuestPresentationTest "$OUT/keys.p12" "${@:2}"
