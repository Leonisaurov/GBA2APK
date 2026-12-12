#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_SDK35_DIR:?Set official platform SDK35 path}"
grep -Eq '^AndroidVersion.ApiLevel[[:space:]]*=[[:space:]]*35$' "$ANDROID_SDK35_DIR/source.properties"
build="$(mktemp -d)"
trap 'rm -rf -- "$build"' EXIT
if command -v javac >/dev/null; then j=(javac); else j=(java -m jdk.compiler/com.sun.tools.javac.Main); fi
"${j[@]}" -d "$build/host" UsbRouteLease.java UsbRouteLeaseTest.java UsbBoundConnect.java UsbBoundConnectTest.java
java -cp "$build/host" com.gitsnup.mgbaandroid.UsbRouteLeaseTest
java -cp "$build/host" com.gitsnup.mgbaandroid.UsbBoundConnectTest
"${j[@]}" -cp "$ANDROID_SDK35_DIR/android.jar" -d "$build/sdk" UsbRouteLease.java UsbRouteObserver.java UsbBoundConnect.java UsbAndroidSocketBinder.java
echo 'PASS Android SDK35 callback source; no device/ADB or route changes'
