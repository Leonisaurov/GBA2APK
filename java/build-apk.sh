#!/usr/bin/env bash
# Java and DEX only. No NDK, JNI, Gradle or emulator.
set -Eeuo pipefail
die(){ printf '%s\n' "$*" >&2;exit 2; }
: "${JAVA_HOME:?Falta JAVA_HOME}" "${ANDROID_HOME:?Falta ANDROID_HOME}"
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
tmp=$(mktemp -d);trap 'rm -rf "$tmp"' EXIT
if [[ ${1:-} == --demo && $# == 2 ]];then
  rom="$tmp/demo.gba"; profile="$root/tools/tests/host_profile.json"; output=$(realpath -m -- "$2")
  node "$root/java/tests/fixture.js" "$rom"
elif [[ $# == 3 ]];then
  rom=$(realpath -e -- "$1"); output=$(realpath -m -- "$2"); profile=$(realpath -e -- "$3")
else die "Uso: $0 --demo salida.apk | $0 ROM.gba salida.apk perfil.json";fi
[[ "$output" == *.apk && "$rom" != "$output" ]] || die "Salida .apk no válida"
size=$(stat -c %s -- "$rom"); ((size>=192 && size<=32*1024*1024)) || die "Tamaño ROM no válido"
sdk="${BUILD_TOOLS_DIR:-$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)}"
jar="${ANDROID_JAR:-$(find "$ANDROID_HOME/platforms" -name android.jar -type f | sort -V | tail -1)}"
for f in aapt2 apksigner d8 zipalign;do [[ -x "$sdk/$f" ]]||die "No se encontró $sdk/$f";done
[[ -r "$jar" ]]||die "No se encontró android.jar"
mkdir -p "$tmp"/{assets,classes,dex};cp -- "$rom" "$tmp/assets/rom.gba"
node "$root/tools/recompiler.js" "$rom" "${RECOMP_BLOCKS:-6000}" --java-dir "$tmp/gen" --profile "$profile"
"$JAVA_HOME/bin/javac" -source 8 -target 8 -bootclasspath "$jar" -d "$tmp/classes" \
 "$root"/java/src/com/gba2apk/game/*.java "$root"/java/android/com/gba2apk/game/*.java "$tmp"/gen/*.java
"$JAVA_HOME/bin/jar" cf "$tmp/classes.jar" -C "$tmp/classes" .
"$sdk/d8" --min-api 24 --lib "$jar" --output "$tmp/dex" "$tmp/classes.jar"
"$sdk/aapt2" link -I "$jar" --manifest "$root/java/AndroidManifest.xml" -A "$tmp/assets" -o "$tmp/raw.apk"
(cd "$tmp/dex" && zip -q "$tmp/raw.apk" classes*.dex)
"$sdk/zipalign" -f 4 "$tmp/raw.apk" "$tmp/aligned.apk"
key="${GBA2APK_DEBUG_KEYSTORE:-$HOME/.android/debug.keystore}"
if [[ ! -f "$key" ]];then
  mkdir -p "$(dirname -- "$key")"
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$key" -alias androiddebugkey -keyalg RSA -keysize 2048 \
    -validity 10000 -storepass android -keypass android -dname 'CN=Android Debug,O=Android,C=US'
fi
"$sdk/apksigner" sign --ks "$key" --ks-key-alias androiddebugkey --ks-pass pass:android \
  --key-pass pass:android --out "$tmp/signed.apk" "$tmp/aligned.apk"
"$sdk/apksigner" verify --verbose "$tmp/signed.apk"
mkdir -p "$(dirname -- "$output")";cp -- "$tmp/signed.apk" "$output";echo "$output"
