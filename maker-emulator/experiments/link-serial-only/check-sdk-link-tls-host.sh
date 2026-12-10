#!/usr/bin/env bash
# JVM simulation of Android's alias selection only; not AndroidKeyStore.
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_SDK_ROOT:?}"
: "${JAVA_HOME:?}"
sdk="$ANDROID_SDK_ROOT/platforms/android-35/android.jar"
src=../../player/src/main/java/com/gitsnup/mgbaandroid
umask 077
temp="$(mktemp -d)"
trap 'rm -rf -- "$temp"' EXIT
"$JAVA_HOME/bin/keytool" -genkeypair -keyalg RSA -keysize 2048 -alias synthetic -dname CN=LinkLabHostPolicy \
    -validity 1 -storetype PKCS12 -keystore "$temp/local.p12" -storepass test-lab-password >/dev/null 2>&1
"$JAVA_HOME/bin/javac" -source 8 -target 8 -Xlint:-options -cp "$sdk" -d "$temp" \
    "$src"/{DirectLanKeys,DirectLanTls}.java LinkLabTlsTrace.java LinkLabTlsTraceTest.java
timeout 35 "$JAVA_HOME/bin/java" -cp "$temp:$sdk" com.gitsnup.mgbaandroid.LinkLabTlsTraceTest "$temp/local.p12"
