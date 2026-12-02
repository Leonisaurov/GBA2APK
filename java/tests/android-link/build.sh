#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../../.." && pwd)
src="$root/java/src/com/gba2apk/game"
tools="${ANDROID_HOME:?}/build-tools/35.0.0"
jar="$ANDROID_HOME/platforms/android-35/android.jar"
out=$(realpath -m -- "$1")
work=$(mktemp -d);trap 'rm -rf "$work"' EXIT
mkdir -p "$work/classes" "$work/dex"
javac -source 8 -target 8 -classpath "$jar" -d "$work/classes" \
  "$src"/{LinkConnection,LinkAttempt,TcpLink,LanDiscoveryPolicy,LinkMailbox,MultiplayerSession,MultiplayerSerial}.java \
  "$root/java/android/com/gba2apk/game/LanDiscovery.java" "$root/java/tests/android-link/AndroidLanProbe.java"
jar cf "$work/classes.jar" -C "$work/classes" .
"$tools/d8" --min-api 34 --lib "$jar" --output "$work/dex" "$work/classes.jar"
"$tools/aapt2" link -I "$jar" --manifest "$root/java/tests/android-link/AndroidManifest.xml" -o "$work/raw.apk"
(cd "$work/dex" && zip -q "$work/raw.apk" classes.dex)
"$tools/zipalign" -f 4 "$work/raw.apk" "$work/aligned.apk"
keytool -genkeypair -keystore "$work/key.jks" -storepass android -keypass android -alias link-ci \
  -keyalg RSA -keysize 2048 -validity 30 -dname 'CN=GBA2APK Synthetic Link CI'
"$tools/apksigner" sign --ks "$work/key.jks" --ks-pass pass:android --out "$out" "$work/aligned.apk"
"$tools/apksigner" verify --verbose "$out"
