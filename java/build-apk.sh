#!/usr/bin/env bash
# Java and DEX only. No NDK, JNI, Gradle or emulator.
set -Eeuo pipefail
die(){ printf '%s\n' "$*" >&2;exit 2; }
backend=${GBA2APK_BUILD_BACKEND:-auto}
if [[ ${1:-} == --backend ]];then
  [[ $# -ge 2 ]] || die "Falta el backend: auto, apkc o sdk."
  backend=$2;shift 2
fi
case "$backend" in auto|apkc|sdk) ;; *) die "Backend Android desconocido: $backend";; esac
apkc_bin=${GBA2APK_APKC_BIN:-apkc}
if [[ "$backend" == auto ]];then
  if [[ -n ${GBA2APK_APKC_BIN:-} ]] || command -v "$apkc_bin" >/dev/null;then backend=apkc;else backend=sdk;fi
fi
if [[ "$backend" == apkc ]];then
  apkc_bin=$(command -v "$apkc_bin") || die "No se encontró apkc; configura GBA2APK_APKC_BIN o usa --backend sdk."
  apkc_bin=$(realpath -e -- "$apkc_bin")
fi
printf '[GBA2APK] Backend Android: %s\n' "$backend"
: "${JAVA_HOME:?Falta JAVA_HOME}" "${ANDROID_HOME:?Falta ANDROID_HOME}"
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
tmp=$(mktemp -d);trap 'rm -rf "$tmp"' EXIT
if [[ ${1:-} == --demo && $# == 2 ]];then
  rom="$tmp/demo.gba"; profile="$root/tools/tests/host_profile.json"; output=$(realpath -m -- "$2")
  node "$root/java/tests/fixture.js" "$rom"
elif [[ $# == 3 ]];then
  rom=$(realpath -e -- "$1"); output=$(realpath -m -- "$2"); profile=$(realpath -e -- "$3")
else die "Uso: $0 [--backend auto|apkc|sdk] (--demo salida.apk | ROM.gba salida.apk perfil.json)";fi
[[ "$output" == *.apk && "$rom" != "$output" ]] || die "Salida .apk no válida"
size=$(stat -c %s -- "$rom"); ((size>=192 && size<=32*1024*1024)) || die "Tamaño ROM no válido"
sdk="${BUILD_TOOLS_DIR:-$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)}"
jar="${ANDROID_JAR:-$(find "$ANDROID_HOME/platforms" -name android.jar -type f | sort -V | tail -1)}"
for f in aapt2 apksigner d8 zipalign;do [[ -x "$sdk/$f" ]]||die "No se encontró $sdk/$f";done
[[ -r "$jar" ]]||die "No se encontró android.jar"
node "$root/tools/recompiler.js" "$rom" "${RECOMP_BLOCKS:-6000}" --java-dir "$tmp/gen" --profile "$profile"
key="${GBA2APK_DEBUG_KEYSTORE:-$HOME/.android/debug.keystore}"
if [[ ! -f "$key" ]];then
  mkdir -p "$(dirname -- "$key")"
  "$JAVA_HOME/bin/keytool" -genkeypair -keystore "$key" -alias androiddebugkey -keyalg RSA -keysize 2048 \
    -validity 10000 -storepass android -keypass android -dname 'CN=Android Debug,O=Android,C=US'
fi
sources=("$root"/java/src/com/gba2apk/game/*.java "$root"/java/android/com/gba2apk/game/*.java "$tmp"/gen/*.java)
apk="$tmp/signed.apk"
if [[ "$backend" == apkc ]];then
  # apkc selects android.jar by the major version of Build Tools.
  revision=$(sed -n 's/^Pkg.Revision=//p' "$sdk/source.properties")
  platform=$(basename "$(dirname "$jar")")
  [[ "$revision" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$platform" == "android-${revision%%.*}" ]] ||
    die "apkc requiere Platform y Build Tools con el mismo API. Ajusta ANDROID_JAR y BUILD_TOOLS_DIR."
  project="$tmp/apkc-project";apk_sdk="$tmp/apkc-sdk";tools="$apk_sdk/build-tools/$revision"
  mkdir -p "$project"/{src/core,src/android,src/generated,res/values,assets} "$tools" "$apk_sdk/platforms/$platform"
  for entry in "$(realpath -e -- "$sdk")"/*;do ln -s -- "$entry" "$tools/";done
  ln -s -- "$(realpath -e -- "$jar")" "$apk_sdk/platforms/$platform/android.jar"
  cp -- "$root/java/AndroidManifest.xml" "$project/"
  cp -- "$root"/java/src/com/gba2apk/game/*.java "$project/src/core/"
  cp -- "$root"/java/android/com/gba2apk/game/*.java "$project/src/android/"
  cp -- "$tmp"/gen/*.java "$project/src/generated/"
  cp -- "$rom" "$project/assets/rom.gba"
  # apkc skips linking if no resource is compiled.
  printf '%s\n' '<resources><string name="apkc_build_marker">GBA2APK</string></resources>' >"$project/res/values/apkc.xml"
  key=$(realpath -e -- "$key")
  java_home=$(realpath -e -- "$JAVA_HOME")
  (
    cd "$project"
    export ANDROID_HOME="$apk_sdk" APKC_JOBS="${APKC_JOBS:-1}" JAVA_HOME="$java_home"
    export JDK_JAVAC_OPTIONS="-source 8 -target 8 -bootclasspath \"$apk_sdk/platforms/$platform/android.jar\""
    "$apkc_bin" build --keystore "$key" --storepass android --keyalias androiddebugkey
  )
  apk="$project/build/app.apk"
  [[ -s "$apk" ]] || die "apkc no produjo build/app.apk."
  unzip -p "$apk" assets/rom.gba | cmp -s -- "$rom" - ||
    die "El APK de apkc no contiene los bytes diagnósticos esperados."
else
  mkdir -p "$tmp"/{assets,classes,dex};cp -- "$rom" "$tmp/assets/rom.gba"
  "$JAVA_HOME/bin/javac" -source 8 -target 8 -bootclasspath "$jar" -d "$tmp/classes" \
   "${sources[@]}"
  "$JAVA_HOME/bin/jar" cf "$tmp/classes.jar" -C "$tmp/classes" .
  "$sdk/d8" --min-api 24 --lib "$jar" --output "$tmp/dex" "$tmp/classes.jar"
  "$sdk/aapt2" link -I "$jar" --manifest "$root/java/AndroidManifest.xml" -A "$tmp/assets" -o "$tmp/raw.apk"
  (cd "$tmp/dex" && zip -q "$tmp/raw.apk" classes*.dex)
  "$sdk/zipalign" -f 4 "$tmp/raw.apk" "$tmp/aligned.apk"
  "$sdk/apksigner" sign --ks "$key" --ks-key-alias androiddebugkey --ks-pass pass:android \
    --key-pass pass:android --out "$tmp/signed.apk" "$tmp/aligned.apk"
fi
"$sdk/apksigner" verify --verbose "$apk"
mkdir -p "$(dirname -- "$output")";cp -- "$apk" "$output";echo "$output"
